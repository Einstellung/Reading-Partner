import { addPluginListener, invoke } from "@tauri-apps/api/core";
import { AbortError, throwIfAborted } from "../platform/app/abort";
import { normalizeForSpeech } from "../soul/voice/speech/normalize";
import {
  voiceArbiter,
  type VoiceArbiter,
  type VoiceLease,
  type VoiceLeaseOwner,
} from "./arbiter";

export const VOICE_PLUGIN = "voice";
export const SPEECH_EVENT = "speech";

export const SPEAK_BEGIN = "plugin:voice|speak_begin";
export const SPEAK_PUSH = "plugin:voice|speak_push";
export const SPEAK_CLOSE = "plugin:voice|speak_close";
export const SPEAK_STOP = "plugin:voice|speak_stop";

export type PlaybackRate = 1 | 1.2 | 1.5;
export type SpeakSentenceFn = (
  text: string,
  rate: PlaybackRate,
  signal: AbortSignal,
) => Promise<void>;

export interface NativeSpeechEvent {
  kind?: string;
  value?: number;
  reason?: string | null;
}

export interface NativeTtsBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  subscribe(
    plugin: string,
    event: string,
    cb: (event: NativeSpeechEvent) => void,
  ): Promise<{ unregister(): Promise<void> }>;
}

export interface NativeSpeakOptions {
  bridge?: NativeTtsBridge;
  startupTimeoutMs?: number;
}

const DEFAULT_STARTUP_TIMEOUT_MS = 25_000;
const HAN_SCRIPT_RE = /\p{Script=Han}/u;

const tauriBridge: NativeTtsBridge = {
  invoke: (command, args) => invoke(command, args),
  subscribe: (plugin, event, cb) =>
    addPluginListener<NativeSpeechEvent>(plugin, event, cb),
};

function stripCitationsAndMarkdown(input: string): string {
  return input
    .replace(/```+[^\n]*\n?/g, "")
    .replace(/[^\S\n]*\[pp?\.\s*\d+[^[\]\n]*\]/gi, "")
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(^|[^\w*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/`+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,3}[-*+]\s+/gm, "");
}

/**
 * Prepare a spoken sentence for TTS: drop visual page anchors/markdown and
 * apply Chinese speech normalization only when Han text is present so English
 * digits do not trigger CJK voice selection.
 */
export function prepareTextForSpeech(text: string): string {
  const cleaned = stripCitationsAndMarkdown(text);
  if (HAN_SCRIPT_RE.test(cleaned)) {
    return normalizeForSpeech(cleaned).replace(/\s+/g, " ").trim();
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

/**
 * Drive one sentence through the native on-device TTS session
 * (`speak_begin` -> `speak_push` -> `speak_close`) and settle on the native
 * `"speech"` event (`speaking: 1` followed by `speaking: 0`).
 */
export function createNativeSpeakSentence(
  options: NativeSpeakOptions = {},
): SpeakSentenceFn {
  const bridge = options.bridge ?? tauriBridge;
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;

  return async (text, rate, signal) => {
    throwIfAborted(signal);
    const prepared = prepareTextForSpeech(text);
    if (!prepared) return;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let sawSpeaking = false;
      let startedTurn = false;
      let listener: { unregister(): Promise<void> } | null = null;
      let startupTimer: ReturnType<typeof setTimeout> | null = null;

      function cleanup(): void {
        if (startupTimer !== null) {
          clearTimeout(startupTimer);
          startupTimer = null;
        }
        signal.removeEventListener("abort", onAbort);
        const sub = listener;
        listener = null;
        if (sub) void sub.unregister().catch(() => {});
      }

      function stopNative(): void {
        if (!startedTurn) return;
        startedTurn = false;
        void bridge.invoke(SPEAK_STOP).catch(() => {});
      }

      function finish(): void {
        if (settled) return;
        settled = true;
        startedTurn = false;
        cleanup();
        resolve();
      }

      function fail(error: unknown): void {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      }

      function onAbort(): void {
        if (settled) return;
        settled = true;
        stopNative();
        cleanup();
        reject(new AbortError());
      }

      const handleEvent = (event: NativeSpeechEvent) => {
        if (settled || event?.kind !== "speaking") return;
        if (typeof event.value === "number" && event.value > 0) {
          sawSpeaking = true;
          if (startupTimer !== null) {
            clearTimeout(startupTimer);
            startupTimer = null;
          }
          return;
        }
        if (event.value === 0) {
          if (!sawSpeaking) {
            if (event.reason === "failed") {
              startedTurn = false;
              fail(new Error("On-device speech synthesis failed."));
            }
            return;
          }
          startedTurn = false;
          if (event.reason === "done" || event.reason == null) {
            finish();
          } else {
            fail(
              new Error(
                event.reason === "interrupted"
                  ? "On-device playback was interrupted."
                  : `On-device speech stopped (${event.reason}).`,
              ),
            );
          }
        }
      };

      signal.addEventListener("abort", onAbort, { once: true });

      void (async () => {
        try {
          const sub = await bridge.subscribe(VOICE_PLUGIN, SPEECH_EVENT, handleEvent);
          if (settled || signal.aborted) {
            void sub.unregister().catch(() => {});
            if (!settled) {
              settled = true;
              cleanup();
              reject(new AbortError());
            }
            return;
          }
          listener = sub;

          await bridge.invoke<number>(SPEAK_BEGIN, { rate });
          startedTurn = true;
          if (signal.aborted) {
            stopNative();
            cleanup();
            if (!settled) {
              settled = true;
              reject(new AbortError());
            }
            return;
          }
          if (settled) return;

          if (!sawSpeaking && startupTimeoutMs > 0) {
            startupTimer = setTimeout(() => {
              startupTimer = null;
              stopNative();
              fail(new Error("On-device speech did not start in time."));
            }, startupTimeoutMs);
          }

          await bridge.invoke<void>(SPEAK_PUSH, { text: prepared });
          if (signal.aborted) {
            stopNative();
            cleanup();
            if (!settled) {
              settled = true;
              reject(new AbortError());
            }
            return;
          }
          if (settled) return;

          await bridge.invoke<void>(SPEAK_CLOSE);
          if (signal.aborted) {
            stopNative();
            cleanup();
            if (!settled) {
              settled = true;
              reject(new AbortError());
            }
          }
        } catch (error) {
          if (signal.aborted) {
            stopNative();
            cleanup();
            if (!settled) {
              settled = true;
              reject(new AbortError());
            }
            return;
          }
          if (!settled) {
            stopNative();
            fail(error);
          }
        }
      })();
    });
  };
}

export interface PlaybackSessionOptions {
  arbiter?: VoiceArbiter;
  owner?: VoiceLeaseOwner;
  bridge?: NativeTtsBridge;
  startupTimeoutMs?: number;
  speakSentence?: SpeakSentenceFn;
  onPreempted?: () => Promise<void> | void;
}

export interface PlaybackSession {
  speak(text: string, rate: PlaybackRate, signal?: AbortSignal): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  isSpeaking(): boolean;
  hasLease(): boolean;
}

/**
 * Coordinates long-form playback under a `VoiceArbiter` lease so dictation
 * or calls cleanly preempt ongoing playback and abort in-flight synthesis.
 */
export function createPlaybackSession(
  options: PlaybackSessionOptions = {},
): PlaybackSession {
  const arbiter = options.arbiter ?? voiceArbiter;
  const owner = options.owner ?? "radio";
  const speakSentence =
    options.speakSentence ??
    createNativeSpeakSentence({
      bridge: options.bridge,
      startupTimeoutMs: options.startupTimeoutMs,
    });

  let lease: VoiceLease | null = null;
  let activeAbort: AbortController | null = null;
  let speaking = false;
  let disposed = false;

  async function ensureLease(): Promise<VoiceLease> {
    if (lease && lease.active) return lease;
    const acquired = await arbiter.acquire({
      owner,
      mode: "playback",
      onPreempt: () => {
        activeAbort?.abort(new AbortError());
        activeAbort = null;
        speaking = false;
        lease = null;
        return options.onPreempted?.();
      },
    });
    if (!acquired) {
      throw new Error("Audio channel is busy.");
    }
    if (disposed) {
      await acquired.release();
      throw new AbortError();
    }
    lease = acquired;
    return acquired;
  }

  async function stop(): Promise<void> {
    activeAbort?.abort(new AbortError());
    activeAbort = null;
    speaking = false;
    const held = lease;
    lease = null;
    await held?.release();
  }

  return {
    async speak(
      text: string,
      rate: PlaybackRate,
      externalSignal?: AbortSignal,
    ): Promise<void> {
      if (disposed || externalSignal?.aborted) {
        throw new AbortError();
      }
      const held = await ensureLease();
      if (disposed || externalSignal?.aborted || !held.active) {
        if (externalSignal?.aborted && held.active && lease === held) {
          throw new AbortError();
        }
        throw new AbortError();
      }

      activeAbort?.abort(new AbortError());
      const controller = new AbortController();
      activeAbort = controller;
      const onExternalAbort = () => controller.abort(new AbortError());
      externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

      speaking = true;
      try {
        await speakSentence(text, rate, controller.signal);
      } finally {
        externalSignal?.removeEventListener("abort", onExternalAbort);
        if (activeAbort === controller) {
          activeAbort = null;
          speaking = false;
        }
      }
    },
    stop,
    async dispose(): Promise<void> {
      if (disposed) return;
      disposed = true;
      await stop();
    },
    isSpeaking(): boolean {
      return speaking;
    },
    hasLease(): boolean {
      return Boolean(lease?.active);
    },
  };
}
