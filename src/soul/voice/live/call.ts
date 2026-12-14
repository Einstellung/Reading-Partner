// The voice call, bound to the real thing (docs/33 M-voice-3): the native
// plugin under it, the soul's back half behind it, and the threads beside it.
// voice-call.ts holds the driver and knows none of this; this file builds the
// bridge and the cascade front (docs/companion/136).
//
// Where the call is held is the caller's: today every screen holds it at the
// door (door-call.ts). What differs is handed in — the threads its lines go to,
// the place the front is told, where the back delivers, and what hanging up
// starts — and everything else is one wiring.

import { companionNameOf, loadSettings } from "../../../platform/app/settings";
import { currentPlatform } from "../../../platform/app/platform";
import { appendMessage, flushThreads, getThread, patchThreadMessage } from "../../../platform/app/threads";
import { markVoiceCorrection } from "../../../platform/app/voice-correction";
import type { BoxOrigin } from "../../../box";
import { appRunner } from "../../../legion/runner/runner";
import { delegableWorkerKinds } from "../../../legion/runner/worker";
import { callBackend, THINK_KIND, type CallTask } from "../../think";
import { bindCallBack } from "../front/backend";
import { createCascadeFront, type FrontCard } from "../front/cascade";
import { frontFixedPrompt } from "../front/context";
import { nativeFiller } from "../front/filler";
import { logMarks } from "../front/marks";
import { frontRoute, liveFrontModel, supportsFrontAudio } from "../front/model";
import { nativeConversation, type ConversationSource } from "../../../voice/conversation";
import { mergeContextualStrings, withLowConfidenceRepair } from "../glossary-repair";
import { createVoiceCall, voiceOpeningKickoff, type VoiceCall } from "../voice-call";
import { harnessLocale, traceModel, traceSource, voiceTrace } from "../harness/trace";
import { callTranscriptWriter, clearCallPreview, showCallPreview, type CallThread } from "./call-transcript";
import { callExtra, openCall } from "./call-host";
import { snapshotReadingFocus } from "./reading-focus";

/** Nothing to hold a call with: no plugin, so no microphone and no player. */
export const NO_VOICE_CALL = "This device cannot hold a voice call.";

/** What every call takes from the screen that started it. */
export interface LiveCallHooks {
  /** A result that came back, opened on screen while it is read out (136 "落盒"). */
  onShow?: (card: FrontCard) => void;
  /**
   * How many of this call's background runs are in flight, and the tool the
   * latest of them is in (null before its first), reported when either may
   * have changed: a phase change, a run going out or coming back, a run
   * calling its next tool (Runner.toolOf).
   */
  onRunning?: (running: number, tool: string | null) => void;
}

/** What `onRunning` reports, from the call's list and the runner's live tool. */
export function runningOf(
  tasks: readonly Pick<CallTask, "runId" | "state">[],
  toolOf: (runId: string) => string | null,
): { running: number; tool: string | null } {
  const running = tasks.filter((t) => t.state === "running");
  const latest = running[running.length - 1];
  return { running: running.length, tool: latest ? toolOf(latest.runId) : null };
}

/** Where one call is held. */
export interface LiveCallSpec extends LiveCallHooks {
  /** What the recogniser is biased towards: the proper names the reader is about to say. */
  contextualStrings: string[];
  /**
   * The front's "where this call is held": a fixed text, or one read again at
   * every turn (the door's, with a brief open: door-call.ts).
   */
  place: string | (() => string | Promise<string>);
  /** The opening note the call is kicked with, in the recogniser's language; voiceOpeningKickoff by default. */
  kickoff?: (locale: string) => string;
  /** Where the back half answers a run handed off from this call. */
  deliverTo: BoxOrigin;
  /**
   * The threads the call's lines are written to, made ready. Asked only once
   * there is a bridge, so a device that cannot call creates no thread.
   */
  threads: () => Promise<CallThread[]>;
  /** The shell's current conversation, read when a spoken line starts. */
  transcriptTarget?: () => Promise<CallThread[]>;
  /** Started once the call is down and not awaited: it has to outlive the call. */
  afterStop?: () => void;
}

function withGlossaryRepair(
  source: ConversationSource,
  glossary: () => readonly string[],
): ConversationSource {
  return {
    start: (onEvent) => source.start((event) => onEvent(withLowConfidenceRepair(event, glossary()))),
    stop: () => source.stop(),
    setVolume: (value) => source.setVolume(value),
    speakBegin: () => source.speakBegin(),
    speakPush: (text) => source.speakPush(text),
    speakClose: () => source.speakClose(),
    speakStop: () => source.speakStop(),
  };
}

/**
 * One call, wired to the device. Null where there is no plugin to hold one —
 * the same `hasNativeSpeech()` gate every other native voice path is behind,
 * applied where the bridge is built (conversation.ts).
 */
export async function createLiveCall(spec: LiveCallSpec): Promise<VoiceCall | null> {
  const settings = await loadSettings();
  // Fixed for the call: a rename lands on the next one (docs/companion/90).
  const name = companionNameOf(settings);
  // The silent bench's script names the recogniser's language for its run.
  const locale = harnessLocale() ?? settings.dictationLocale;
  const baseTerms = mergeContextualStrings(spec.contextualStrings, callExtra()?.glossary?.(), [name]);
  const host = currentPlatform();
  const route = frontRoute(settings);
  let captureAudio = (host === "ios" || host === "macos" || host === "android") && !!route && supportsFrontAudio(route.providerId, route.modelId);
  const rawBridge = nativeConversation({ locale, contextualStrings: baseTerms, captureAudio });
  if (!rawBridge) return null;
  const bridge = withGlossaryRepair(rawBridge, () =>
    mergeContextualStrings(baseTerms, callExtra()?.glossary?.()),
  );

  // The front answers each turn with one short call and hands the rest to the
  // back half (docs/companion/136); the turns are not on the durable runtime.
  // Lines go to the call's threads as they settle, addressed by their stamp
  // (call-transcript.ts).
  const write = callTranscriptWriter(spec.transcriptTarget ?? await spec.threads(), {
    append: appendMessage,
    patch(key, threadId, id, patch, user) {
      if (user && (captureAudio || user.corrected)) {
        const row = getThread(key, threadId)?.messages.find((message) => message.id === id);
        if (row?.text !== user.expectedText) return;
        if (user.corrected) markVoiceCorrection(user.expectedText, patch.text);
      }
      patchThreadMessage(key, threadId, id, patch);
    },
    now: Date.now,
    ...(spec.transcriptTarget ? { preview: showCallPreview, clear: clearCallPreview } : {}),
  });
  const fixed = spec.place;
  const place = typeof fixed === "string" ? () => fixed : fixed;
  // One id for the whole call: the back half files its runs under it, and the
  // front's requests carry it as their session (prompt cache, affinity).
  const callId = crypto.randomUUID();
  const back = bindCallBack({
    backend: callBackend(),
    callId,
    deliverTo: spec.deliverTo,
    // `think` is the front's own kind and is offered here whatever the soul's catalogue lists.
    kinds: () => [THINK_KIND, ...delegableWorkerKinds().filter((k) => k !== THINK_KIND)],
  });
  const filler = nativeFiller();
  const front = createCascadeFront({
    model: liveFrontModel(callId, () => { captureAudio = false; }),
    backend: back,
    place,
    name,
    write,
    ...(spec.transcriptTarget ? { preview: write.preview, clear: write.clear } : {}),
    // Whatever a screen lays on the call while it lasts (call-host.ts): a prep's steps and its two tools.
    attached: () => callExtra()?.place() ?? null,
    extraTools: () => callExtra()?.tools() ?? [],
    filler,
    locale,
    marks: logMarks,
    trace: voiceTrace,
    onShow: spec.onShow ?? (() => {}),
  });
  await front.open({
    prompt: frontFixedPrompt(name),
    // The cascade reads its own context per turn (deps.place); this one is not read.
    context: () => ({ name, place: typeof fixed === "string" ? fixed : "", list: front.list(), lines: [] }),
    tools: [],
    audio: { subscribe: () => () => {} },
    record: () => {},
  });
  // Both wrappers hand back what they are given unless the silent bench is armed.
  const call = createVoiceCall({
    bridge: traceSource(bridge),
    model: traceModel(front.model),
    transcript: {
      ...front.transcript,
      ...(spec.transcriptTarget ? {
        end: async () => {
          await write.end();
          await flushThreads();
        },
      } : {}),
    },
    front,
    kickoff: (spec.kickoff ?? voiceOpeningKickoff)(locale),
    readingFocus: snapshotReadingFocus,
    acceptAudio: () => captureAudio,
  });
  const runner = appRunner();
  const report = () => {
    const { running, tool } = runningOf(back.tasks(), (id) => runner.toolOf(id));
    spec.onRunning?.(running, tool);
  };
  // Open from the first phase past idle until it falls back to idle or the call
  // is stopped: what the program says in the call goes through the front.
  let closeCall: (() => void) | null = null;
  const closed = () => {
    closeCall?.();
    closeCall = null;
  };
  const reporting = [
    call.subscribePhase(report),
    back.subscribe(report),
    runner.subscribe(report),
    call.subscribePhase((phase) => {
      if (phase === "idle") closed();
      else closeCall ??= openCall((text) => front.say(text));
    }),
  ];
  return {
    ...call,
    async start(): Promise<void> {
      // The filler lines are made while the call opens. One asked for before
      // they are ready is synthesised from its text instead.
      void filler.prime(locale).catch((e) => console.warn("RP-FRONT cue prime failed", e));
      await call.start();
    },
    async stop(): Promise<void> {
      closed();
      await call.stop();
      for (const off of reporting) off();
      spec.onRunning?.(0, null);
      await front.close();
      spec.afterStop?.();
    },
  };
}
