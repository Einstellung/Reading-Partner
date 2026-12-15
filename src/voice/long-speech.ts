import { addPluginListener, invoke } from "@tauri-apps/api/core";
import {
  prepareTextForSpeech,
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_STOP,
  SPEECH_EVENT,
  VOICE_PLUGIN,
  type NativeSpeechEvent,
  type PlaybackRate,
} from "./playback";

export const PLAYHEAD_EVENT = "playhead";
export const SPEAK_PUSH_BATCH = "plugin:voice|speak_push_batch";
export const SPEAK_POSITION = "plugin:voice|speak_position";
export const SET_NOW_PLAYING = "plugin:voice|set_now_playing";

export type RemoteControlAction = "play" | "pause" | "toggle" | "next" | "previous";

export type NativePlayheadEvent =
  | {
      kind: "scheduled";
      utterance: number;
      index: number;
      startsInMs: number;
      durationMs: number;
      complete: boolean;
    }
  | {
      kind: "played";
      utterance: number;
      index: number;
    }
  | {
      kind: "remote";
      action: RemoteControlAction;
    }
  | {
      kind: "interruption";
      state: "began" | "ended";
      shouldResume: boolean;
    }
  | {
      kind: "route-pause";
      reason: string;
    };

export interface NativeSpeechPosition {
  speaking: boolean;
  utterance: number;
  index: number;
  charOffset: number;
  playedMs: number;
}

export interface NowPlayingMeta {
  title: string | null;
  subtitle?: string | null;
  playing: boolean;
  rate: PlaybackRate;
  elapsedMs?: number;
  durationMs?: number;
}

export interface QueuedSpeechSegment {
  id: string;
  spokenText: string;
}

export type LongSpeechStatus =
  | "idle"
  | "playing"
  | "paused"
  | "waiting"
  | "finished"
  | "error";

export interface PlayheadSnapshot {
  readonly status: LongSpeechStatus;
  readonly index: number;
  readonly segmentId: string | null;
  readonly startedAtMs: number | null;
  readonly durationMs: number | null;
  readonly rate: PlaybackRate;
  readonly error: string | null;
}

export interface LongSpeechBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  subscribe(
    plugin: string,
    event: string,
    cb: (event: unknown) => void,
  ): Promise<{ unregister(): Promise<void> }>;
}

export interface LongSpeechClock {
  now(): number;
}

export interface LongSpeechOptions {
  bridge?: LongSpeechBridge;
  clock?: LongSpeechClock;
  onSegmentStart?: (index: number, segmentId: string) => void;
  onSegmentEnd?: (index: number, segmentId: string) => void;
  onFinished?: () => void;
  onWaiting?: (nextIndex: number) => void;
  onRemote?: (action: RemoteControlAction) => void;
  onInterruption?: (state: "began" | "ended", shouldResume: boolean) => void;
  onRoutePause?: (reason: string) => void;
}

export interface LongSpeechSession {
  start(
    segments: readonly QueuedSpeechSegment[],
    startIndex: number,
    rate: PlaybackRate,
    opts?: { closed?: boolean },
  ): Promise<void>;
  append(
    segments: readonly QueuedSpeechSegment[],
    opts?: { closed?: boolean },
  ): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  syncFromNative(): Promise<void>;
  updateNowPlaying(meta: NowPlayingMeta): Promise<void>;
  getSnapshot(): PlayheadSnapshot;
  subscribe(fn: () => void): () => void;
  dispose(): Promise<void>;
}

const defaultBridge: LongSpeechBridge = {
  invoke: (command, args) => invoke(command, args),
  subscribe: (plugin, event, cb) => addPluginListener<unknown>(plugin, event, cb),
};

const defaultClock: LongSpeechClock = {
  now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
};

/**
 * Linear `[0, 1]` progress for the active segment from native audio timing,
 * or `null` when authoritative native timing has not arrived yet.
 */
export function playheadProgressAt(
  snapshot: PlayheadSnapshot | null | undefined,
  nowMs: number,
): number | null {
  if (!snapshot) return null;
  if (snapshot.startedAtMs === null || snapshot.durationMs === null) return null;
  if (snapshot.durationMs <= 0) return 1;
  const raw = (nowMs - snapshot.startedAtMs) / snapshot.durationMs;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return raw;
}

export function createLongSpeechSession(
  options: LongSpeechOptions = {},
): LongSpeechSession {
  const bridge = options.bridge ?? defaultBridge;
  const clock = options.clock ?? defaultClock;

  const listeners = new Set<() => void>();
  let speechSub: { unregister(): Promise<void> } | null = null;
  let playheadSub: { unregister(): Promise<void> } | null = null;
  let subPromise: Promise<void> | null = null;
  let disposed = false;

  let activeSegments: QueuedSpeechSegment[] = [];
  let pushedLogicalIndices: number[] = [];
  let scannedThrough = 0;
  let turnClosed = true;
  let activeUtterance: number | null = null;
  let pauseRequested = false;
  let pausedByRoute = false;
  let opSeq = 0;

  const timingByLogical = new Map<number, { startedAtMs: number; durationMs: number }>();

  let snapshot: PlayheadSnapshot = {
    status: "idle",
    index: 0,
    segmentId: null,
    startedAtMs: null,
    durationMs: null,
    rate: 1,
    error: null,
  };

  function publish(next: PlayheadSnapshot): void {
    snapshot = next;
    for (const fn of [...listeners]) fn();
  }

  function segmentIdAt(idx: number): string | null {
    return activeSegments[idx]?.id ?? null;
  }

  function buildSnapshot(
    status: LongSpeechStatus,
    index: number,
    rate: PlaybackRate,
    error: string | null,
  ): PlayheadSnapshot {
    const timing = status === "playing" ? timingByLogical.get(index) : undefined;
    return {
      status,
      index,
      segmentId: segmentIdAt(index),
      startedAtMs: timing?.startedAtMs ?? null,
      durationMs: timing?.durationMs ?? null,
      rate,
      error,
    };
  }

  function handleSpeechEvent(raw: unknown): void {
    if (disposed || !raw || typeof raw !== "object") return;
    const ev = raw as NativeSpeechEvent;
    if (ev.kind !== "speaking") return;
    if (ev.value !== 0 || activeUtterance === null) return;

    const currentIdx = snapshot.index;
    const currentRate = snapshot.rate;
    activeUtterance = null;

    if (pauseRequested) {
      pauseRequested = false;
      return;
    }

    if (pausedByRoute && ev.reason === "lost") {
      pausedByRoute = false;
      publish(buildSnapshot("paused", currentIdx, currentRate, null));
      return;
    }

    if (ev.reason === "failed") {
      publish(buildSnapshot("error", currentIdx, currentRate, "On-device speech synthesis failed."));
      return;
    }

    if (!turnClosed) {
      const waitIdx = activeSegments.length;
      publish(buildSnapshot("waiting", waitIdx, currentRate, null));
      options.onWaiting?.(waitIdx);
      return;
    }

    publish(buildSnapshot("finished", activeSegments.length, currentRate, null));
    options.onFinished?.();
  }

  function handlePlayheadEvent(raw: unknown): void {
    if (disposed || !raw || typeof raw !== "object") return;
    const ev = raw as NativePlayheadEvent;

    switch (ev.kind) {
      case "scheduled": {
        if (activeUtterance === null || ev.utterance !== activeUtterance) return;
        const logicalIdx = pushedLogicalIndices[ev.index];
        if (logicalIdx === undefined) return;
        const timing = {
          startedAtMs: clock.now() + Math.max(0, ev.startsInMs),
          durationMs: Math.max(0, ev.durationMs),
        };
        timingByLogical.set(logicalIdx, timing);
        if (logicalIdx === snapshot.index && snapshot.status === "playing") {
          publish(buildSnapshot("playing", logicalIdx, snapshot.rate, null));
        }
        return;
      }

      case "played": {
        if (activeUtterance === null || ev.utterance !== activeUtterance) return;
        const finishedIdx = pushedLogicalIndices[ev.index];
        if (finishedIdx === undefined) return;
        const finishedId = segmentIdAt(finishedIdx);
        if (finishedId) options.onSegmentEnd?.(finishedIdx, finishedId);

        const nextNative = ev.index + 1;
        if (nextNative < pushedLogicalIndices.length) {
          const nextIdx = pushedLogicalIndices[nextNative]!;
          publish(buildSnapshot("playing", nextIdx, snapshot.rate, null));
          const nextId = segmentIdAt(nextIdx);
          if (nextId) options.onSegmentStart?.(nextIdx, nextId);
        } else if (!turnClosed) {
          const waitIdx = activeSegments.length;
          activeUtterance = null;
          publish(buildSnapshot("waiting", waitIdx, snapshot.rate, null));
          options.onWaiting?.(waitIdx);
        }
        return;
      }

      case "remote": {
        options.onRemote?.(ev.action);
        return;
      }

      case "interruption": {
        if (ev.state === "began" && snapshot.status === "playing") {
          void pause().then(() => {
            if (!disposed) options.onInterruption?.("began", false);
          });
        } else {
          options.onInterruption?.(ev.state, Boolean(ev.shouldResume));
        }
        return;
      }

      case "route-pause": {
        pausedByRoute = true;
        if (snapshot.status === "playing") {
          activeUtterance = null;
          publish(buildSnapshot("paused", snapshot.index, snapshot.rate, null));
        }
        options.onRoutePause?.(ev.reason);
        return;
      }
    }
  }

  async function ensureSubscribed(): Promise<void> {
    if (speechSub && playheadSub) return;
    if (subPromise) {
      await subPromise;
      return;
    }
    subPromise = (async () => {
      const [sSub, pSub] = await Promise.all([
        bridge.subscribe(VOICE_PLUGIN, SPEECH_EVENT, handleSpeechEvent),
        bridge.subscribe(VOICE_PLUGIN, PLAYHEAD_EVENT, handlePlayheadEvent),
      ]);
      if (disposed) {
        void sSub.unregister().catch(() => {});
        void pSub.unregister().catch(() => {});
        return;
      }
      speechSub = sSub;
      playheadSub = pSub;
    })().finally(() => {
      subPromise = null;
    });
    await subPromise;
  }

  async function pushSlice(
    segments: readonly QueuedSpeechSegment[],
    fromIndex: number,
    seq: number,
  ): Promise<void> {
    const batch: string[] = [];
    for (let i = fromIndex; i < segments.length; i += 1) {
      const spoken = prepareTextForSpeech(segments[i]!.spokenText);
      if (!spoken) continue;
      batch.push(spoken);
      pushedLogicalIndices.push(i);
    }
    scannedThrough = segments.length;
    if (batch.length > 0 && seq === opSeq && !disposed) {
      await bridge.invoke<number>(SPEAK_PUSH_BATCH, { texts: batch });
    }
  }

  async function pause(): Promise<void> {
    if (disposed) return;
    opSeq += 1;
    const preserveIndex = snapshot.index;
    const rate = snapshot.rate;
    const wasSpeaking = activeUtterance !== null;
    pauseRequested = wasSpeaking;
    activeUtterance = null;
    timingByLogical.clear();
    if (wasSpeaking) {
      await bridge.invoke(SPEAK_STOP).catch(() => {});
    }
    if (disposed) return;
    pauseRequested = false;
    publish(buildSnapshot("paused", preserveIndex, rate, null));
  }

  return {
    async start(segments, startIndex, rate, opts = {}) {
      if (disposed) return;
      const seq = ++opSeq;
      pausedByRoute = false;
      pauseRequested = false;
      activeSegments = [...segments];
      pushedLogicalIndices = [];
      timingByLogical.clear();
      turnClosed = opts.closed ?? true;

      const bounded = Math.max(0, Math.min(startIndex, Math.max(0, segments.length - 1)));
      scannedThrough = bounded;

      await ensureSubscribed();
      if (disposed || seq !== opSeq) return;

      const batch: string[] = [];
      for (let i = bounded; i < segments.length; i += 1) {
        const spoken = prepareTextForSpeech(segments[i]!.spokenText);
        if (!spoken) continue;
        batch.push(spoken);
        pushedLogicalIndices.push(i);
      }
      scannedThrough = segments.length;

      if (batch.length === 0) {
        activeUtterance = null;
        if (turnClosed) {
          publish(buildSnapshot("finished", segments.length, rate, null));
          options.onFinished?.();
        } else {
          publish(buildSnapshot("waiting", bounded, rate, null));
          options.onWaiting?.(bounded);
        }
        return;
      }

      const firstIdx = pushedLogicalIndices[0]!;
      const utterance = await bridge.invoke<number>(SPEAK_BEGIN, { rate });
      if (disposed || seq !== opSeq) {
        void bridge.invoke(SPEAK_STOP).catch(() => {});
        return;
      }

      activeUtterance = utterance;
      publish(buildSnapshot("playing", firstIdx, rate, null));
      const firstId = segmentIdAt(firstIdx);
      if (firstId) options.onSegmentStart?.(firstIdx, firstId);

      await bridge.invoke<number>(SPEAK_PUSH_BATCH, { texts: batch });
      if (disposed || seq !== opSeq) return;

      if (turnClosed) {
        await bridge.invoke(SPEAK_CLOSE);
      }
    },

    async append(segments, opts = {}) {
      if (disposed || activeUtterance === null) return;
      const seq = opSeq;
      activeSegments = [...segments];
      if (segments.length > scannedThrough) {
        await pushSlice(segments, scannedThrough, seq);
      }
      if (disposed || seq !== opSeq || activeUtterance === null) return;
      if (opts.closed && !turnClosed) {
        turnClosed = true;
        await bridge.invoke(SPEAK_CLOSE);
      }
    },

    pause,

    async stop() {
      if (disposed) return;
      opSeq += 1;
      const wasSpeaking = activeUtterance !== null;
      pauseRequested = wasSpeaking;
      activeUtterance = null;
      pausedByRoute = false;
      activeSegments = [];
      pushedLogicalIndices = [];
      timingByLogical.clear();
      if (wasSpeaking) {
        await bridge.invoke(SPEAK_STOP).catch(() => {});
      }
      pauseRequested = false;
      if (disposed) return;
      publish(buildSnapshot("idle", 0, snapshot.rate, null));
      await bridge
        .invoke(SET_NOW_PLAYING, { title: null, playing: false, rate: snapshot.rate })
        .catch(() => {});
    },

    async syncFromNative() {
      if (disposed || activeUtterance === null) return;
      let pos: NativeSpeechPosition;
      try {
        pos = await bridge.invoke<NativeSpeechPosition>(SPEAK_POSITION);
      } catch {
        return;
      }
      if (disposed || activeUtterance === null) return;
      if (!pos.speaking || pos.utterance !== activeUtterance || pos.index < 0) return;
      const logicalIdx = pushedLogicalIndices[pos.index];
      if (logicalIdx === undefined || logicalIdx === snapshot.index) return;
      publish(buildSnapshot("playing", logicalIdx, snapshot.rate, null));
      const id = segmentIdAt(logicalIdx);
      if (id) options.onSegmentStart?.(logicalIdx, id);
    },

    async updateNowPlaying(meta) {
      if (disposed) return;
      await bridge
        .invoke(SET_NOW_PLAYING, {
          title: meta.title,
          subtitle: meta.subtitle ?? null,
          playing: meta.playing,
          rate: meta.rate,
          ...(meta.elapsedMs !== undefined ? { elapsedMs: meta.elapsedMs } : {}),
          ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
        })
        .catch(() => {});
    },

    getSnapshot: () => snapshot,

    subscribe: (fn) => {
      if (disposed) return () => {};
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },

    async dispose() {
      if (disposed) return;
      opSeq += 1;
      const wasSpeaking = activeUtterance !== null;
      activeUtterance = null;
      disposed = true;
      listeners.clear();
      const sSub = speechSub;
      const pSub = playheadSub;
      speechSub = null;
      playheadSub = null;
      if (wasSpeaking) {
        void bridge.invoke(SPEAK_STOP).catch(() => {});
      }
      void sSub?.unregister().catch(() => {});
      void pSub?.unregister().catch(() => {});
    },
  };
}
