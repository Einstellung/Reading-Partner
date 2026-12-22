// The full-duplex call's binding to the native side (docs/45, docs/33
// M-voice-3). The microphone stays open while the companion speaks, so the
// native half decides who is talking on the audio thread — turn-detect.ts
// transliterated, or iOS 26's own SpeechDetector, whichever the probe settles
// on — and announces the verdicts here. A caller may opt in to receiving a
// completed user utterance as WAV alongside its transcript.
//
// The voice is the soul's (docs/71), on whatever desk it speaks over.
//
// Its own event name rather than a fifth `dictation` kind, for the reason the
// plugin's README states: the dictation reducer has no default branch, its four
// kinds are the whole vocabulary, and hold-to-talk is already on TestFlight. The
// reducer below DOES have a default branch, which is what lets the native side
// add a kind — a VAD that reports differently, a barge-in that carries one more
// number — without the webview holding `undefined` and throwing inside a
// callback nobody catches.
//
//   plugin:voice|start_conversation   { locale?, contextualStrings?, captureAudio? }
//   plugin:voice|stop_conversation    -> —
//   plugin:voice|set_speech_volume    { value }        0..1
//   plugin:voice|speak_begin          -> utterance number
//   plugin:voice|speak_push           { text }
//   plugin:voice|speak_close
//   plugin:voice|speak_stop           -> SpeechStopped
//   plugin event ("voice", "conversation")   payload: ConversationEvent
//
// The four speak_* commands exist (plugins/voice/src/session.rs); the three
// conversation ones are this file's half of a contract the native side of
// M-voice-3 still has to meet.

import { addPluginListener, invoke } from "@tauri-apps/api/core";
import { joinSpeech } from "./dictation";
import { hasNativeSpeech } from "../platform/app/platform";
import {
  voiceArbiter,
  type VoiceArbiter,
  type VoiceLease,
  type VoiceLeaseOwner,
} from "./arbiter";
import {
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PUSH,
  SPEAK_STOP,
  VOICE_PLUGIN,
} from "./playback";

// --- the events -------------------------------------------------------------

/**
 * Where a barge-in cut the companion off. The authority is the event, not
 * `speak_stop`'s answer: Swift stops the player the instant it hears the user,
 * long before an invoke could reach it, so by the time the command runs there is
 * nothing playing and it answers with the sentinel (plugins/voice/README.md).
 */
export interface SpeechCut {
  /** The speaking turn that was cut, as `speak_begin` numbered it. */
  utterance: number;
  /** Which sentence of that turn was playing, from 0. */
  sentence: number;
  /** How far into that sentence the playhead was, in characters. */
  charOffset: number;
  /** The same position in milliseconds. */
  playedMs: number;
}

/**
 * One sentence's loudness over time, handed over as the sentence is queued and
 * before any of it has been heard (docs/45). The mouth is drawn from this and
 * not from the microphone: while the companion speaks the microphone carries
 * the room, and a mouth driven by the room opens at whoever is nearest.
 *
 * `startsInMs` is a delay and not a timestamp. The native side counts from the
 * player's own position, already less the output latency, so the webview stamps
 * the event as it arrives and counts from there; nothing has to reconcile the
 * host clock with `performance.now()`, and the only error left is the hop.
 */
export interface SpeechEnvelope {
  /** The speaking turn, as `speak_begin` numbered it. */
  utterance: number;
  /** Which sentence of that turn, from 0. */
  sentence: number;
  /** How long after this event the sentence's first sample is heard. */
  startsInMs: number;
  /** What one value covers: 25 ms, which is 40 values a second. */
  windowMs: number;
  /** 0..1, one per window, in order. */
  values: number[];
}

/** The span of the call's audio timeline a recognizer result covers. */
export interface SpeechRange {
  startMs: number;
  endMs: number;
}

/** A word/phrase run whose recognition confidence fell below threshold. */
export interface UncertainSpan {
  text: string;
  confidence: number;
}

/** Why a conversation is up or down. */
export type ConversationReason =
  | "opened"
  | "closed"
  | "interrupted"
  | "released"
  | "lost"
  | "failed";

/**
 * One thing the native side has to say. Every event carries the turn it belongs
 * to: a call is a sequence of user turns, numbered from 1, and a late result can
 * arrive after the turn it belongs to is over.
 *
 * The four barge-in kinds are turn-detect.ts's vocabulary (`duck`, `stop`,
 * `resume`, `end`) with the same meanings, because on device that machine is
 * what emits them.
 */
export type ConversationEvent =
  // Someone crossed the line and it looks like the user. Drop the playback's
  // volume; tear nothing down. Not yet a turn.
  | { kind: "speech-duck"; turn: number }
  // It really is the user. The playback is already stopped on the native side;
  // `cut` says where, which is what truncates the reply in the transcript.
  | { kind: "speech-stop"; turn: number; cut: SpeechCut }
  // The duck was a false alarm and nothing was ever stopped. Put the volume back.
  | { kind: "speech-resume"; turn: number }
  // A recognizer's current hypothesis, when the source supports live text.
  | { kind: "speech-partial"; turn: number; text: string }
  // The user stopped talking: this is their turn, as the recognizer had it at
  // the moment the hangover expired. `silentMs` is the measured gap.
  | {
      kind: "speech-end";
      turn: number;
      text: string;
      silentMs: number;
      uncertain?: UncertainSpan[];
      audioWavBase64?: string;
    }
  // A stretch the recognizer settled after the turn had already been answered.
  // `range` is what says which turn it belongs to — a final can arrive a second
  // after the turn it completes was sent to the model.
  | { kind: "final"; turn: number; text: string; range: SpeechRange; uncertain?: UncertainSpan[] }
  // Input level 0..1, for the orb. Carries no text.
  | { kind: "level"; turn: number; value: number }
  // The call itself came up or went away. `reason` is why.
  | { kind: "state"; turn: number; running: boolean; reason: ConversationReason }
  // The turn's playback finished, whether it was said to the end (`done`), ran
  // out of audio (`underrun`), was cut off (`interrupted`) or lost the engine.
  // The `speech` event's `speaking: 0` half, carried here so one stream is the
  // whole call.
  //
  // `reason` does not separate a turn that ended from a turn that lost its
  // tail. The relay marks the last sentence `last` only once nothing is pending,
  // in flight or ready (plugins/voice/src/tts/relay.rs); a sentence whose
  // synthesis failed never becomes ready, so if the failure is the last one of a
  // turn no sentence is ever marked, and the player reports `underrun` for a
  // turn that is over as far as the model is concerned. What separates the two
  // is whether the orchestrator has closed the turn, not what this says, and
  // the orchestrator uses that and ignores `reason`.
  | { kind: "spoken"; turn: number; utterance: number; reason: string }
  // One sentence's envelope, ahead of the sentence being heard. Display only:
  // nothing in the call's own state reads it, and a build that drops it on the
  // floor loses a moving mouth and nothing else.
  | {
      kind: "envelope";
      turn: number;
      utterance: number;
      sentence: number;
      startsInMs: number;
      windowMs: number;
      values: number[];
    };

// --- what a payload has to carry ---------------------------------------------

// A default branch is only half of what this file promised. A native build that
// keeps a kind and changes its payload — a `cut` that grew a field and lost one,
// a `speech-end` that stopped carrying text — throws on `undefined.trim()`
// inside the microphone's own callback, which is the throw this event exists to
// prevent. So every field either side reads is checked before it is read, and an
// event that does not carry what its kind promises is ignored exactly like a
// kind nobody has heard of.

function finite(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * The envelope an event claims to carry, or null when it does not carry one.
 * Every number is checked: one NaN through the mouth's smoother poisons every
 * frame after it and the mouth never comes back (orb.ts, `clampLevel`).
 */
export function speechEnvelope(v: unknown): SpeechEnvelope | null {
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>;
  const utterance = finite(e.utterance);
  const sentence = finite(e.sentence);
  const startsInMs = finite(e.startsInMs);
  const windowMs = finite(e.windowMs);
  if (utterance === null || sentence === null || startsInMs === null) return null;
  if (windowMs === null || windowMs <= 0) return null;
  if (!Array.isArray(e.values) || e.values.length === 0) return null;
  const values: number[] = [];
  for (const raw of e.values) {
    const value = finite(raw);
    if (value === null) return null;
    values.push(value < 0 ? 0 : value > 1 ? 1 : value);
  }
  return { utterance, sentence, startsInMs, windowMs, values };
}

/** The text an event claims to carry, or null if it carries none. */
export function speechText(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** Validated low-confidence spans from an event payload, or []. */
export function speechUncertain(v: unknown): UncertainSpan[] {
  if (!Array.isArray(v)) return [];
  const spans: UncertainSpan[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    const confidence = finite(raw.confidence);
    if (!text || confidence === null || confidence < 0 || confidence > 1) continue;
    spans.push({ text, confidence });
  }
  return spans;
}

/**
 * The barge-in position an event claims to carry. Only `sentence` has to be
 * there: it is the one the transcript is cut at, and the rest is for showing.
 */
export function speechCut(v: unknown): SpeechCut | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  const sentence = finite(c.sentence);
  if (sentence === null) return null;
  return {
    utterance: finite(c.utterance) ?? 0,
    sentence,
    charOffset: finite(c.charOffset) ?? 0,
    playedMs: finite(c.playedMs) ?? 0,
  };
}

// --- the reducer ------------------------------------------------------------

/** What the events add up to, for a view that has to draw the call. */
export interface ConversationState {
  /** The call is up. */
  readonly running: boolean;
  /** Why it is up or down. */
  readonly reason: ConversationReason | null;
  /** The highest turn number any event has carried. */
  readonly turn: number;
  /** Last input level 0..1. */
  readonly level: number;
  /** The playback's volume is down pending a verdict on who is talking. */
  readonly ducked: boolean;
  /** What the user's last finished turn said, late finals folded in. */
  readonly heard: string;
  /** Where the last barge-in cut the companion, or null if none has. */
  readonly cut: SpeechCut | null;
}

export const EMPTY_CONVERSATION: ConversationState = {
  running: false,
  reason: null,
  turn: 0,
  level: 0,
  ducked: false,
  heard: "",
  cut: null,
};

export function applyConversationEvent(
  s: ConversationState,
  e: ConversationEvent,
): ConversationState {
  // Every kind carries one, and an event from a turn that has already been
  // superseded must not wind the counter back.
  const turn = Math.max(s.turn, typeof e?.turn === "number" ? e.turn : 0);
  switch (e?.kind) {
    case "speech-duck":
      return { ...s, turn, ducked: true };
    case "speech-resume":
      return { ...s, turn, ducked: false };
    case "speech-stop": {
      // The stop happened whether or not it said where, so the duck is over
      // either way; only the position is dropped.
      const cut = speechCut(e.cut);
      return cut ? { ...s, turn, ducked: false, cut } : { ...s, turn, ducked: false };
    }
    case "speech-end": {
      const said = speechText(e.text);
      if (said === null) return { ...s, turn, ducked: false };
      return { ...s, turn, ducked: false, heard: said.trim() };
    }
    case "final": {
      const text = speechText(e.text)?.trim();
      // A final for the turn on the floor extends what was heard; one for an
      // older turn is the orchestrator's business (it repairs the message it
      // already sent) and changes nothing on screen.
      if (!text || e.turn !== s.turn) return { ...s, turn };
      return { ...s, turn, heard: joinSpeech(s.heard, text) };
    }
    case "level": {
      // Without this the orb draws with NaN.
      const value = finite(e.value);
      return value === null ? { ...s, turn } : { ...s, turn, level: value };
    }
    case "state": {
      if (typeof e.running !== "boolean") return { ...s, turn };
      return {
        ...s,
        turn,
        running: e.running,
        reason: typeof e.reason === "string" ? e.reason : null,
        // A call that went away is not holding a duck.
        ducked: e.running ? s.ducked : false,
        level: e.running ? s.level : 0,
      };
    }
    case "spoken":
      return { ...s, turn };
    // The mouth's, not the state's. It goes out to whoever subscribed to it
    // (voice-call.ts) and nothing here keeps it: a queue of sentences held in
    // reducer state would be re-rendered forty times a second.
    case "envelope":
      return { ...s, turn };
    // A kind this build has never heard of. The whole reason the call has an
    // event of its own: the native side can grow one without a webview that
    // predates it throwing on the microphone's own callback. Ignoring it still
    // means counting the turn it carries — a `final` for that turn arrives
    // next, and if the counter never moved it is dropped as stale and the
    // user's own words are lost.
    default:
      return turn === s.turn ? s : { ...s, turn };
  }
}

// --- the host's side --------------------------------------------------------

export { SPEAK_BEGIN, SPEAK_CLOSE, SPEAK_PUSH, SPEAK_STOP, VOICE_PLUGIN };
export const CONVERSATION_EVENT = "conversation";

export const START_CONVERSATION = "plugin:voice|start_conversation";
export const STOP_CONVERSATION = "plugin:voice|stop_conversation";
export const SET_SPEECH_VOLUME = "plugin:voice|set_speech_volume";
/** Make the program's cue lines for a language ahead of need (front/filler.ts). */
export const PRIME_SPEECH_CUES = "plugin:voice|prime_speech_cues";
/** Say one cue line as a turn of its own; answers the turn's number. */
export const SPEAK_CUE = "plugin:voice|speak_cue";

/** `speak_stop`'s answer. A sentinel on the barge-in path; see SpeechCut. */
export interface SpeechStopped {
  utterance: number;
  sentence: number;
  positionMs: number;
  durationMs: number;
}

export interface ConversationOptions {
  /** BCP-47. Unset follows the device, which is what mis-transcribes Chinese. */
  locale?: string;
  /** Proper names to bias recognition towards. */
  contextualStrings?: string[];
  /** Include the utterance's raw WAV as base64 at its confirmed endpoint. */
  captureAudio?: boolean;
  /** Keep the full-duplex microphone/recognizer alive when iOS enters background / screen lock. */
  allowBackground?: boolean;
  /** Voice arbiter lease owner; defaults to `"call"`. */
  owner?: VoiceLeaseOwner;
}

// The commands and the one subscription as parameters rather than imports, for
// the reason dictation.ts takes a bridge: off iOS there is no plugin, so the
// command strings, the argument keys and the event name are otherwise checked by
// nothing until a device build. Injected rather than mocked because mock.module
// rewrites the whole worker's registry and does not roll back (pitfall 119).
export interface ConversationBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  subscribe(
    plugin: string,
    event: string,
    cb: (e: ConversationEvent) => void,
  ): Promise<{ unregister(): Promise<void> }>;
}

/**
 * The native call. Everything the session orchestrator's effects are executed
 * against; it holds no state of its own beyond the one listener.
 */
export interface ConversationSource {
  start(onEvent: (e: ConversationEvent) => void): Promise<void>;
  stop(): Promise<void>;
  /** Playback volume 0..1. The duck lowers it; the resume puts it back. */
  setVolume(value: number): Promise<void>;
  /** Open a turn of speech; the answer is its utterance number. */
  speakBegin(): Promise<number>;
  speakPush(text: string): Promise<void>;
  speakClose(): Promise<void>;
  speakStop(): Promise<SpeechStopped>;
}

class NativeConversation implements ConversationSource {
  private listener: { unregister(): Promise<void> } | null = null;
  private lease: VoiceLease | null = null;
  private active = false;
  private stopPromise: Promise<void> | null = null;

  constructor(
    private readonly options: ConversationOptions,
    private readonly bridge: ConversationBridge,
    private readonly arbiter: VoiceArbiter = voiceArbiter,
  ) {}

  async start(onEvent: (e: ConversationEvent) => void): Promise<void> {
    const owner = this.options.owner ?? "call";
    const lease = await this.arbiter.acquire({
      owner,
      mode: "duplex",
      onPreempt: async () => {
        await this.stop().catch(() => {});
      },
    });
    if (!lease) {
      throw new Error("Voice channel is busy.");
    }
    this.lease = lease;
    try {
      this.listener = await this.bridge.subscribe(VOICE_PLUGIN, CONVERSATION_EVENT, onEvent);
      this.active = true;
      await this.bridge.invoke<void>(START_CONVERSATION, {
        locale: this.options.locale,
        contextualStrings: this.options.contextualStrings,
        ...(this.options.captureAudio ? { captureAudio: true } : {}),
        ...(this.options.allowBackground ? { allowBackground: true } : {}),
      });
    } catch (e) {
      this.active = false;
      this.drop();
      throw e;
    }
  }

  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    if (!this.active && !this.listener && !this.lease) return;
    const shouldInvoke = this.active;
    this.active = false;
    const promise = (async () => {
      try {
        if (shouldInvoke) {
          await this.bridge.invoke<void>(STOP_CONVERSATION);
        }
      } finally {
        this.drop();
      }
    })();
    this.stopPromise = promise;
    try {
      await promise;
    } finally {
      if (this.stopPromise === promise) this.stopPromise = null;
    }
  }

  async setVolume(value: number): Promise<void> {
    await this.bridge.invoke<void>(SET_SPEECH_VOLUME, { value });
  }

  async speakBegin(): Promise<number> {
    return (await this.bridge.invoke<number>(SPEAK_BEGIN)) ?? 0;
  }

  async speakPush(text: string): Promise<void> {
    await this.bridge.invoke<void>(SPEAK_PUSH, { text });
  }

  async speakClose(): Promise<void> {
    await this.bridge.invoke<void>(SPEAK_CLOSE);
  }

  async speakStop(): Promise<SpeechStopped> {
    return await this.bridge.invoke<SpeechStopped>(SPEAK_STOP);
  }

  private drop(): void {
    void this.listener?.unregister().catch(() => {});
    this.listener = null;
    const lease = this.lease;
    this.lease = null;
    void lease?.release();
  }
}

/** For tests and for anything that has its own transport. */
export function createNativeConversation(
  options: ConversationOptions,
  bridge: ConversationBridge,
  arbiter: VoiceArbiter = voiceArbiter,
): ConversationSource {
  return new NativeConversation(options, bridge, arbiter);
}

const tauriBridge: ConversationBridge = {
  invoke: (command, args) => invoke(command, args),
  subscribe: (plugin, event, cb) => addPluginListener<ConversationEvent>(plugin, event, cb),
};

/** The host's call, or null where there is no plugin to hold one. */
export function nativeConversation(
  options: ConversationOptions = {},
): ConversationSource | null {
  if (!hasNativeSpeech()) return null;
  return new NativeConversation(options, tauriBridge);
}
