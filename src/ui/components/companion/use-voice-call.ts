// The orb's half of the voice call (docs/45, docs/33 M-voice-3). Everything
// that decides anything is in soul/voice/voice-call.ts and is tested
// without React; what is left here is a component's lifetime around it — build
// the call on the first start, tear it down on unmount, and turn two of its
// three streams into state.
//
// The third stays a callback. A level event arrives many times a second and the
// orb draws it on an animation frame (docs/45), so it never becomes state:
// `subscribeLevel` is stable across calls, and the orb keeps its subscription
// through a start and a stop.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { doorDate } from "../../../soul";
import type { FrontCard } from "../../../soul/voice/front/cascade";
import { NO_VOICE_CALL } from "../../../soul/voice/live/call";
import { callNarrating, registerCallHost, subscribeCallNarrating, type CallBuilder } from "../../../soul/voice/live/call-host";
import { createDoorVoiceCall } from "../../../soul/voice/live/door-call";
import type { SessionPhase } from "../../../soul/voice/voice-session";
import { registerVoiceCallHost } from "../../../soul/voice/harness/trace";
import type { VoiceCall, VoiceCallError, VoiceCallView } from "../../../soul/voice/voice-call";
import type { SpeechEnvelope } from "../../../voice/conversation";
import type { VoiceCallHandle } from "../orb/orb";
import { voiceReadiness } from "../../../voice";
import type { TurnActivity } from "../../../ai/turn-view/activity";
import { withCard, withoutCard } from "./call-cards";
import { attentionWithScan, backgroundScan, workWithScan } from "./background-scan";
import { useAttention } from "./use-attention";
import { resolveVoiceThread, type CallDestination } from "./voice-destination";
import type { Attention } from "./companion-motion";
import type { WorkKind } from "./pose";

export interface VoiceCallOptions {
  /** Whether the reader has a book open behind the corner: the door call's front is told so. */
  inReader?: boolean;
  destination?: () => CallDestination;
  /** The book open behind the call, whose title and outline bias recognition (door-call.ts). */
  openBookId?: string | null;
  bookTitle?: string | null;
}


export type { VoiceCallView };

/**
 * What the view is plus where the body is looking. `attention` is not on
 * VoiceCallView because the call is a domain and the word belongs to the
 * component that draws it (ui/components/companion).
 */
export interface VoiceCallState extends VoiceCallView {
  /** Default door date for a call started from Lumen. */
  startedOn: string | null;
  attention: Attention;
  /** What the work looks like while the attention is on it (pose.ts). */
  work: WorkKind;
  /** The call is reading a book aloud: speaking holds the book (pose.ts). Off unless the read_aloud mode sets it. */
  narrating: boolean;
  /** The results that came back during the call, open on screen (docs/companion/136 "落盒"). */
  cards: FrontCard[];
  dismissCard: (number: number) => void;
}

export function useVoiceCall(opts: VoiceCallOptions): VoiceCallState {
  const { inReader = false, destination, openBookId = null, bookTitle = null } = opts;
  const [phase, setPhase] = useState<SessionPhase>("idle");
  const [startedOn, setStartedOn] = useState<string | null>(null);
  const [error, setError] = useState<VoiceCallError | null>(null);
  const [cards, setCards] = useState<FrontCard[]>([]);
  const showCard = useCallback((card: FrontCard) => setCards((open) => withCard(open, card)), []);
  const [running, setRunning] = useState(0);
  const [backTool, setBackTool] = useState<string | null>(null);
  const onRunning = useCallback((n: number, tool: string | null) => {
    setRunning(n);
    setBackTool(tool);
  }, []);
  const dismissCard = useCallback((number: number) => setCards((open) => withoutCard(open, number)), []);
  const callRef = useRef<VoiceCall | null>(null);
  const unsubsRef = useRef<(() => void)[]>([]);
  // Whether a start is already on its way, so a double tap does not build two
  // calls onto one microphone.
  const startingRef = useRef(false);
  const levelCbs = useRef(new Set<(level: number) => void>());
  // Same shape as the level subscription and for the same reason: the body
  // keeps one subscription across a start and a stop.
  const activityCbs = useRef(new Set<(event: TurnActivity) => void>());
  // The envelope is the level's twin: a handful of events per answer rather
  // than many per second, but read on the same animation frame and for the same
  // reason kept out of state.
  const envelopeCbs = useRef(new Set<(envelope: SpeechEnvelope | null) => void>());
  // The latest options, read at start time: a call is started from a gesture,
  // not from a render, and rebuilding the callbacks per render would churn the
  // orb's props for no reason.
  const optsRef = useRef({ inReader, destination, openBookId, bookTitle });
  optsRef.current = { inReader, destination, openBookId, bookTitle };

  const subscribeLevel = useCallback((cb: (level: number) => void) => {
    levelCbs.current.add(cb);
    return () => {
      levelCbs.current.delete(cb);
    };
  }, []);

  const subscribeActivity = useCallback((cb: (event: TurnActivity) => void) => {
    activityCbs.current.add(cb);
    return () => {
      activityCbs.current.delete(cb);
    };
  }, []);

  const tools = useAttention(subscribeActivity);
  // A run in flight while the call waits on the reader: the eyes go to the desk.
  const scanning = backgroundScan(running, phase);
  const attention = attentionWithScan(tools.attention, scanning);
  const work = workWithScan(tools.work, scanning, backTool);
  const narrating = useSyncExternalStore(subscribeCallNarrating, callNarrating, () => false);

  const subscribeEnvelope = useCallback((cb: (envelope: SpeechEnvelope | null) => void) => {
    envelopeCbs.current.add(cb);
    return () => {
      envelopeCbs.current.delete(cb);
    };
  }, []);

  const drop = useCallback(() => {
    for (const off of unsubsRef.current) off();
    unsubsRef.current = [];
    const call = callRef.current;
    callRef.current = null;
    return call;
  }, []);

  // `build` is a call another screen asked for (call-host.ts requestCall).
  // Without one the call is held where the screen says.
  const startWith = useCallback((build?: CallBuilder) => {
    if (lineTaken(callRef.current, startingRef.current)) return;
    // A call that ended without a hang-up is still held: let it go before
    // building the next one.
    drop();
    startingRef.current = true;
    // A new attempt starts with a clean line: the sentence a failed or lost call
    // left above the body is about that call, and the corner is on every screen
    // now, so it would otherwise stay up until the next failure replaced it.
    setError(null);
    void (async () => {
      try {
        const ready = await voiceReadiness.ensureReady({
          source: "call",
          onReady: () => startWith(build),
        });
        if (!ready) return;
        // The day at the door is the day the call starts on, and stays that day.
        const hooks = { onShow: showCard, onRunning };
        const date = doorDate();
        const call = build
          ? await build(hooks)
          : await createDoorVoiceCall({
              date,
              inReader: optsRef.current.inReader,
              openBookId: optsRef.current.openBookId,
              bookTitle: optsRef.current.bookTitle,
              ...(optsRef.current.destination ? {
                transcriptTarget: async () => {
                  const destination = optsRef.current.destination?.() ?? { place: "door" };
                  return [await resolveVoiceThread(destination, date)];
                },
              } : {}),
              ...hooks,
            });
        if (!call) {
          setError({ reason: "start-failed", message: NO_VOICE_CALL });
          return;
        }
        setStartedOn(build ? null : date);
        callRef.current = call;
        unsubsRef.current = [
          call.subscribePhase(setPhase),
          call.subscribeError(setError),
          call.subscribeLevel((v) => {
            for (const cb of levelCbs.current) cb(v);
          }),
          call.subscribeActivity((e) => {
            for (const cb of activityCbs.current) cb(e);
          }),
          call.subscribeEnvelope((e) => {
            for (const cb of envelopeCbs.current) cb(e);
          }),
        ];
        await call.start();
      } catch (e) {
        drop();
        setStartedOn(null);
        setError({
          reason: "start-failed",
          message: e instanceof Error ? e.message : String(e),
        });
      } finally {
        startingRef.current = false;
      }
    })();
  }, [drop, onRunning, showCard]);
  const start = useCallback(() => startWith(), [startWith]);
  useEffect(() => registerCallHost({ start: startWith }), [startWith]);

  const stop = useCallback(() => {
    const call = drop();
    setPhase("idle");
    setStartedOn(null);
    setRunning(0);
    setBackTool(null);
    setError(null);
    void call?.stop().catch(() => {});
  }, [drop]);

  // The call is the orb's, and the orb going away ends it. Foreground-only v1:
  // nothing survives the component (docs/33 "分期").
  // The silent bench starts and stops the call the page would (docs/platform/560).
  useEffect(() => (import.meta.env.DEV ? registerVoiceCallHost({ start, stop }) : undefined), [start, stop]);

  useEffect(() => {
    return () => {
      const call = drop();
      void call?.stop().catch(() => {});
    };
  }, [drop]);

  return { phase, startedOn, error, start, stop, subscribeLevel, subscribeEnvelope, attention, work, narrating, cards, dismissCard };
}

/**
 * Whether a start must wait: another start is on its way, or the call held is
 * up. A call whose start failed, or that the native side ended (iOS cut it off,
 * the line was lost), stays held until the next start but takes nothing: its
 * error says to tap to start again, and that tap builds a new call. The phone
 * holds one Lumen for the app's whole life (PhoneApp.tsx), so a dead call that
 * counted here would leave the call key doing nothing until a relaunch.
 */
export function lineTaken(held: Pick<VoiceCall, "snapshot"> | null, starting: boolean): boolean {
  return starting || (held !== null && held.snapshot().running);
}

/**
 * The call as the body reads it. The body takes an error as a key into its own
 * lines (interrupted, lost) or as a sentence to show as-is; the call reports a
 * reason and a sentence, so the reason goes first where there is a line for it.
 */
export function voiceCallHandle(call: VoiceCallView): VoiceCallHandle {
  const error = call.error
    ? call.error.reason === "interrupted" || call.error.reason === "lost"
      ? call.error.reason
      : call.error.message
    : null;
  return {
    phase: call.phase,
    start: call.start,
    stop: call.stop,
    error,
    subscribeLevel: call.subscribeLevel,
    subscribeEnvelope: call.subscribeEnvelope,
  };
}
