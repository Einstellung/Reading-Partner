import { addPluginListener, invoke } from "@tauri-apps/api/core";
import { AbortError, throwIfAborted } from "../platform/app/abort";
import { normalizeForSpeech, stripCitationsAndMarkdown } from "./speech/normalize";
import { createSpeechSplitter } from "./speech/split";
import {
  voiceArbiter,
  type VoiceArbiter,
  type VoiceLease,
  type VoiceLeaseOwner,
} from "./arbiter";

export const VOICE_PLUGIN = "voice";
export const SPEECH_EVENT = "speech";
const PLAYHEAD_EVENT = "playhead";

export const SPEAK_BEGIN = "plugin:voice|speak_begin";
export const SPEAK_PUSH = "plugin:voice|speak_push";
export const SPEAK_PUSH_BATCH = "plugin:voice|speak_push_batch";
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
  utterance?: number;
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

export interface SpeechStream {
  push(chunk: string): void;
  finish(): Promise<void>;
  abort(): void;
}

export interface NativeSpeechStreamOptions extends NativeSpeakOptions {
  rate?: PlaybackRate;
  onSettled?: (error?: Error) => void;
}

const HAN_SCRIPT_RE = /\p{Script=Han}/u;

const tauriBridge: NativeTtsBridge = {
  invoke: (command, args) => invoke(command, args),
  subscribe: (plugin, event, cb) =>
    addPluginListener<NativeSpeechEvent>(plugin, event, cb),
};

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

/**
 * Stream reply chunks through `createSpeechSplitter({ preserveLatin: true })`
 * into one native TTS turn (`speak_begin` -> `speak_push_batch` per sentence ->
 * `speak_close`). Opens the native turn lazily on the first emitted sentence.
 */
export function createNativeSpeechStream(
  options: NativeSpeechStreamOptions = {},
): SpeechStream {
  const bridge = options.bridge ?? tauriBridge;
  const rate = options.rate ?? 1;
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const splitter = createSpeechSplitter({ preserveLatin: true });

  let utterance: number | null = null;
  let pushedAny = false;
  let sawSpeaking = false;
  let sawPlayhead = false;
  let armedTimer = false;
  let closed = false;
  let aborted = false;
  let settled = false;
  let terminal: { kind: "resolved" } | { kind: "rejected"; error: unknown } | null = null;
  let waiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];
  let listener: { unregister(): Promise<void> } | null = null;
  let playheadListener: { unregister(): Promise<void> } | null = null;
  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<void> = Promise.resolve();

  function cleanup(): void {
    if (startupTimer !== null) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    const sub = listener;
    listener = null;
    if (sub) void sub.unregister().catch(() => {});
    const pSub = playheadListener;
    playheadListener = null;
    if (pSub) void pSub.unregister().catch(() => {});
  }

  function stopNative(): void {
    if (utterance === null) return;
    const activeUtt = utterance;
    utterance = null;
    void bridge.invoke(SPEAK_STOP, { utterance: activeUtt }).catch(() => {});
  }

  function settleOk(): void {
    if (settled) return;
    settled = true;
    utterance = null;
    terminal = { kind: "resolved" };
    cleanup();
    const pending = waiters;
    waiters = [];
    for (const waiter of pending) waiter.resolve();
    options.onSettled?.();
  }

  function settleErr(error: unknown): void {
    if (settled) return;
    settled = true;
    const normalized = error instanceof Error ? error : new Error(String(error));
    terminal = { kind: "rejected", error: normalized };
    cleanup();
    const pending = waiters;
    waiters = [];
    for (const waiter of pending) waiter.reject(normalized);
    options.onSettled?.(normalized);
  }

  function settleEndedReason(reason: string | null | undefined): void {
    utterance = null;
    if (reason === "done" || reason === "interrupted" || reason == null) {
      settleOk();
    } else if (reason === "failed") {
      settleErr(new Error("On-device speech synthesis failed."));
    } else {
      settleErr(new Error(`On-device speech stopped (${reason}).`));
    }
  }

  const handlePlayheadEvent = (event: NativeSpeechEvent) => {
    if (settled || !event || typeof event !== "object") return;
    if (utterance === null || event.utterance !== utterance) return;
    if (event.kind === "scheduled" || event.kind === "played") {
      sawPlayhead = true;
      sawSpeaking = true;
      if (startupTimer !== null) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
      return;
    }
    if (event.kind === "ended") {
      sawPlayhead = true;
      settleEndedReason(event.reason);
    }
  };

  const handleEvent = (event: NativeSpeechEvent) => {
    if (settled || event?.kind !== "speaking") return;
    if (utterance === null || !pushedAny) return;
    if (typeof event.value === "number" && event.value > 0) {
      sawSpeaking = true;
      if (startupTimer !== null) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
      return;
    }
    if (event.value === 0) {
      if (sawPlayhead) return;
      if (!sawSpeaking) {
        if (event.reason === "failed") {
          utterance = null;
          settleErr(new Error("On-device speech synthesis failed."));
        }
        return;
      }
      settleEndedReason(event.reason);
    }
  };

  function enqueueSentence(text: string): void {
    if (aborted || closed || settled) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    queue = queue
      .then(async () => {
        if (aborted || settled) return;
        if (utterance === null) {
          const sub = await bridge.subscribe(VOICE_PLUGIN, SPEECH_EVENT, handleEvent);
          if (aborted || settled) {
            void sub.unregister().catch(() => {});
            return;
          }
          listener = sub;
          let pSub: { unregister(): Promise<void> } | null = null;
          try {
            pSub = await bridge.subscribe(VOICE_PLUGIN, PLAYHEAD_EVENT, handlePlayheadEvent);
          } catch {
            pSub = null;
          }
          if (pSub) {
            if (aborted || settled) {
              void pSub.unregister().catch(() => {});
              return;
            }
            playheadListener = pSub;
          }
          const begun = await bridge.invoke<number>(SPEAK_BEGIN, { rate });
          if (aborted || settled) {
            if (begun != null) void bridge.invoke(SPEAK_STOP, { utterance: begun }).catch(() => {});
            cleanup();
            return;
          }
          utterance = begun;
        }
        const activeUtt = utterance;
        if (activeUtt === null || aborted || settled) return;
        if (!armedTimer && !sawSpeaking && startupTimeoutMs > 0) {
          armedTimer = true;
          startupTimer = setTimeout(() => {
            startupTimer = null;
            stopNative();
            settleErr(new Error("On-device speech did not start in time."));
          }, startupTimeoutMs);
        }
        pushedAny = true;
        await bridge.invoke<number>(SPEAK_PUSH_BATCH, { texts: [trimmed], utterance: activeUtt });
      })
      .catch((error) => {
        if (aborted || settled) return;
        stopNative();
        settleErr(error);
      });
  }

  function waitForTerminal(): Promise<void> {
    if (terminal) {
      return terminal.kind === "resolved"
        ? Promise.resolve()
        : Promise.reject(terminal.error);
    }
    return new Promise<void>((resolve, reject) => {
      waiters.push({ resolve, reject });
    });
  }

  return {
    push(chunk: string): void {
      if (aborted || closed || settled) return;
      for (const sentence of splitter.push(chunk)) enqueueSentence(sentence.text);
    },
    finish(): Promise<void> {
      if (!closed) {
        if (!aborted && !settled) {
          for (const sentence of splitter.end()) enqueueSentence(sentence.text);
        }
        closed = true;
        queue = queue
          .then(async () => {
            if (aborted || settled) return;
            if (utterance === null) {
              settleOk();
              return;
            }
            await bridge.invoke<void>(SPEAK_CLOSE, { utterance });
          })
          .catch((error) => {
            if (aborted || settled) return;
            stopNative();
            settleErr(error);
          });
      }
      return waitForTerminal();
    },
    abort(): void {
      if (aborted || settled) return;
      aborted = true;
      stopNative();
      settleErr(new AbortError());
    },
  };
}

/**
 * Stream reply chunks through `createSpeechSplitter({ preserveLatin: true })`
 * and speak each emitted sentence sequentially with `speakSentence`.
 */
export function createSentenceSpeechStream(
  speakSentence: SpeakSentenceFn,
  options: { rate?: PlaybackRate } = {},
): SpeechStream {
  const rate = options.rate ?? 1;
  const splitter = createSpeechSplitter({ preserveLatin: true });
  const controller = new AbortController();

  let queue: Promise<void> = Promise.resolve();
  let closed = false;
  let aborted = false;
  let failed: { error: unknown } | null = null;

  function enqueueSentence(text: string): void {
    if (aborted || closed || failed) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    queue = queue
      .then(async () => {
        if (aborted || failed || controller.signal.aborted) return;
        await speakSentence(trimmed, rate, controller.signal);
      })
      .catch((error) => {
        if (failed) return;
        failed = { error };
      });
  }

  return {
    push(chunk: string): void {
      if (aborted || closed || failed) return;
      for (const sentence of splitter.push(chunk)) enqueueSentence(sentence.text);
    },
    async finish(): Promise<void> {
      if (aborted) throw new AbortError();
      if (!closed) {
        if (!failed) {
          for (const sentence of splitter.end()) enqueueSentence(sentence.text);
        }
        closed = true;
      }
      await queue;
      if (failed) throw failed.error;
      if (aborted) throw new AbortError();
    },
    abort(): void {
      if (aborted) return;
      aborted = true;
      const err = new AbortError();
      if (!failed) failed = { error: err };
      controller.abort(err);
    },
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
