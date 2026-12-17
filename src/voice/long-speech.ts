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
export const SPEAK_PAUSE = "plugin:voice|speak_pause";
export const SPEAK_RESUME = "plugin:voice|speak_resume";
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
    }
  | {
      kind: "ended";
      utterance: number;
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
  startupTimeoutMs?: number;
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
  pause(opts?: { hardStop?: boolean }): Promise<void>;
  resume(): Promise<boolean>;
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
  const startupTimeoutMs = options.startupTimeoutMs ?? 12_000;

  const listeners = new Set<() => void>();
  let speechSub: { unregister(): Promise<void> } | null = null;
  let playheadSub: { unregister(): Promise<void> } | null = null;
  let subPromise: Promise<void> | null = null;
  let disposed = false;

  let activeSegments: QueuedSpeechSegment[] = [];
  let pushedLogicalIndices: number[] = [];
  let pushedSegmentIds: string[] = [];
  let scannedThrough = 0;
  let turnClosed = true;
  let activeUtterance: number | null = null;
  let starting = false;
  let pendingAppend: { segments: readonly QueuedSpeechSegment[]; closed?: boolean } | null = null;
  let nativePaused = false;
  let pausedAtMs: number | null = null;
  let pauseRequested = false;
  let pausedByRoute = false;
  let resumeAfterInterruption = false;
  let nextWaitLogicalIdx = 0;
  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let opSeq = 0;
  let playheadSeq = 0;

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

  function clearStartupTimer(): void {
    if (startupTimer !== null) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
  }

  function armStartupTimer(seq: number, firstIdx: number, rate: PlaybackRate): void {
    clearStartupTimer();
    if (startupTimeoutMs <= 0) return;
    startupTimer = setTimeout(() => {
      startupTimer = null;
      if (disposed || seq !== opSeq || activeUtterance === null) return;
      const utt = activeUtterance;
      activeUtterance = null;
      starting = false;
      pendingAppend = null;
      nativePaused = false;
      pausedAtMs = null;
      timingByLogical.clear();
      playheadSeq += 1;
      void bridge.invoke(SPEAK_STOP, { utterance: utt }).catch(() => {});
      publish(buildSnapshot("error", firstIdx, rate, "On-device speech did not start in time."));
    }, startupTimeoutMs);
  }

  function finishTurn(utt: number, reason: string): void {
    if (activeUtterance === null || utt !== activeUtterance) return;
    clearStartupTimer();
    const currentIdx = snapshot.index;
    const currentRate = snapshot.rate;
    activeUtterance = null;
    starting = false;
    pendingAppend = null;
    nativePaused = false;
    pausedAtMs = null;
    timingByLogical.clear();
    playheadSeq += 1;

    if (pauseRequested) {
      pauseRequested = false;
      return;
    }

    if (reason !== "done") {
      void bridge.invoke(SPEAK_STOP, { utterance: utt }).catch(() => {});
    }

    if (pausedByRoute && reason === "lost") {
      pausedByRoute = false;
      publish(buildSnapshot("paused", currentIdx, currentRate, null));
      return;
    }

    if (reason === "interrupted" || reason === "lost") {
      publish(buildSnapshot("paused", currentIdx, currentRate, null));
      return;
    }

    if (reason === "failed" || reason === "underrun") {
      if (reason === "underrun" && !turnClosed) {
        const waitIdx = Math.max(activeSegments.length, nextWaitLogicalIdx);
        publish(buildSnapshot("waiting", waitIdx, currentRate, null));
        options.onWaiting?.(waitIdx);
        return;
      }
      publish(
        buildSnapshot(
          "error",
          currentIdx,
          currentRate,
          reason === "underrun"
            ? "On-device speech synthesis timed out."
            : "On-device speech synthesis failed.",
        ),
      );
      return;
    }

    if (reason !== "done") {
      publish(buildSnapshot("paused", currentIdx, currentRate, null));
      return;
    }

    if (!turnClosed) {
      const waitIdx = Math.max(activeSegments.length, nextWaitLogicalIdx);
      publish(buildSnapshot("waiting", waitIdx, currentRate, null));
      options.onWaiting?.(waitIdx);
      return;
    }

    publish(buildSnapshot("finished", activeSegments.length, currentRate, null));
    options.onFinished?.();
  }

  function handleSpeechEvent(raw: unknown): void {
    if (disposed || !raw || typeof raw !== "object") return;
    const ev = raw as NativeSpeechEvent;
    if (ev.kind !== "speaking") return;
    if (ev.value !== 0 || activeUtterance === null) return;
    finishTurn(activeUtterance, ev.reason ?? "done");
  }

  function handlePlayheadEvent(raw: unknown): void {
    if (disposed || !raw || typeof raw !== "object") return;
    const ev = raw as NativePlayheadEvent;

    switch (ev.kind) {
      case "scheduled": {
        if (activeUtterance === null || ev.utterance !== activeUtterance) return;
        clearStartupTimer();
        const logicalIdx = pushedLogicalIndices[ev.index];
        if (logicalIdx === undefined) return;
        const existing = timingByLogical.get(logicalIdx);
        const baseNow = nativePaused && pausedAtMs !== null ? pausedAtMs : clock.now();
        const timing = existing
          ? {
              startedAtMs: existing.startedAtMs,
              durationMs: Math.max(0, ev.durationMs),
            }
          : {
              startedAtMs: baseNow + ev.startsInMs,
              durationMs: Math.max(0, ev.durationMs),
            };
        timingByLogical.set(logicalIdx, timing);
        playheadSeq += 1;
        if (logicalIdx === snapshot.index && snapshot.status === "playing") {
          publish(buildSnapshot("playing", logicalIdx, snapshot.rate, null));
        }
        return;
      }

      case "played": {
        if (activeUtterance === null || ev.utterance !== activeUtterance) return;
        clearStartupTimer();
        const finishedIdx = pushedLogicalIndices[ev.index];
        if (finishedIdx === undefined) return;
        const finishedId = segmentIdAt(finishedIdx);
        if (finishedId) options.onSegmentEnd?.(finishedIdx, finishedId);

        const nextNative = ev.index + 1;
        if (nextNative < pushedLogicalIndices.length) {
          const nextIdx = pushedLogicalIndices[nextNative]!;
          playheadSeq += 1;
          publish(buildSnapshot(nativePaused ? "paused" : "playing", nextIdx, snapshot.rate, null));
          const nextId = segmentIdAt(nextIdx);
          if (nextId) options.onSegmentStart?.(nextIdx, nextId);
        } else if (!turnClosed) {
          const waitIdx = activeSegments.length;
          nextWaitLogicalIdx = waitIdx;
          activeUtterance = null;
          nativePaused = false;
          pausedAtMs = null;
          playheadSeq += 1;
          publish(buildSnapshot("waiting", waitIdx, snapshot.rate, null));
          options.onWaiting?.(waitIdx);
        }
        return;
      }

      case "ended": {
        finishTurn(ev.utterance, ev.reason);
        return;
      }

      case "remote": {
        options.onRemote?.(ev.action);
        return;
      }

      case "interruption": {
        if (ev.state === "began") {
          const wasPlaying = snapshot.status === "playing";
          resumeAfterInterruption = wasPlaying;
          if (wasPlaying) {
            void pauseInternal(false, true).then(() => {
              if (!disposed) options.onInterruption?.("began", false);
            });
          } else {
            options.onInterruption?.("began", false);
          }
        } else {
          const shouldResume = Boolean(ev.shouldResume) && resumeAfterInterruption;
          resumeAfterInterruption = false;
          options.onInterruption?.(ev.state, shouldResume);
        }
        return;
      }

      case "route-pause": {
        pausedByRoute = true;
        resumeAfterInterruption = false;
        clearStartupTimer();
        const prevUtt = activeUtterance;
        activeUtterance = null;
        starting = false;
        pendingAppend = null;
        nativePaused = false;
        pausedAtMs = null;
        timingByLogical.clear();
        playheadSeq += 1;
        if (prevUtt !== null) {
          void bridge.invoke(SPEAK_STOP, { utterance: prevUtt }).catch(() => {});
        }
        if (snapshot.status === "playing") {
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
      const sSub = await bridge.subscribe(VOICE_PLUGIN, SPEECH_EVENT, handleSpeechEvent);
      let pSub: { unregister(): Promise<void> };
      try {
        pSub = await bridge.subscribe(VOICE_PLUGIN, PLAYHEAD_EVENT, handlePlayheadEvent);
      } catch (err) {
        await sSub.unregister().catch(() => {});
        throw err;
      }
      if (disposed) {
        await sSub.unregister().catch(() => {});
        await pSub.unregister().catch(() => {});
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
    utterance: number,
  ): Promise<void> {
    const batch: string[] = [];
    const batchIndices: number[] = [];
    const batchIds: string[] = [];
    for (let i = fromIndex; i < segments.length; i += 1) {
      const spoken = prepareTextForSpeech(segments[i]!.spokenText);
      if (!spoken) continue;
      batch.push(spoken);
      batchIndices.push(i);
      batchIds.push(segments[i]!.id);
    }
    if (batch.length > 0 && seq === opSeq && !disposed) {
      await bridge.invoke<number>(SPEAK_PUSH_BATCH, { texts: batch, utterance });
      if (seq !== opSeq || disposed) return;
      pushedLogicalIndices.push(...batchIndices);
      pushedSegmentIds.push(...batchIds);
    }
    if (seq === opSeq && !disposed) {
      scannedThrough = segments.length;
    }
  }

  async function pauseInternal(
    clearInterruptionResume: boolean,
    hardStop = false,
  ): Promise<void> {
    if (disposed) return;
    if (clearInterruptionResume) {
      resumeAfterInterruption = false;
    }
    if (!hardStop && nativePaused && activeUtterance !== null) {
      if (snapshot.status !== "paused") {
        publish(buildSnapshot("paused", snapshot.index, snapshot.rate, null));
      }
      return;
    }

    const seq = ++opSeq;
    const prevUtt = activeUtterance;

    if (!hardStop && prevUtt !== null && !starting) {
      const paused = await bridge
        .invoke<boolean>(SPEAK_PAUSE, { utterance: prevUtt })
        .catch(() => false);
      if (disposed || seq !== opSeq || activeUtterance !== prevUtt) return;
      if (paused === true) {
        clearStartupTimer();
        pendingAppend = null;
        nativePaused = true;
        pausedAtMs = clock.now();
        playheadSeq += 1;
        publish(buildSnapshot("paused", snapshot.index, snapshot.rate, null));
        return;
      }
    }

    starting = false;
    pendingAppend = null;
    nativePaused = false;
    pausedAtMs = null;
    clearStartupTimer();
    const preserveIndex = snapshot.index;
    const rate = snapshot.rate;
    pauseRequested = prevUtt !== null;
    activeUtterance = null;
    timingByLogical.clear();
    playheadSeq += 1;
    if (prevUtt !== null) {
      await bridge.invoke(SPEAK_STOP, { utterance: prevUtt }).catch(() => {});
    }
    if (disposed || seq !== opSeq) return;
    pauseRequested = false;
    publish(buildSnapshot("paused", preserveIndex, rate, null));
  }

  async function resumeInternal(): Promise<boolean> {
    if (disposed || !nativePaused || activeUtterance === null) return false;
    const seq = ++opSeq;
    const utt = activeUtterance;
    const resumed = await bridge
      .invoke<boolean>(SPEAK_RESUME, { utterance: utt })
      .catch(() => false);
    if (disposed || seq !== opSeq || activeUtterance !== utt) return false;
    if (resumed !== true) {
      nativePaused = false;
      pausedAtMs = null;
      activeUtterance = null;
      timingByLogical.clear();
      playheadSeq += 1;
      void bridge.invoke(SPEAK_STOP, { utterance: utt }).catch(() => {});
      return false;
    }
    const pauseDeltaMs = pausedAtMs !== null ? Math.max(0, clock.now() - pausedAtMs) : 0;
    if (pauseDeltaMs > 0) {
      for (const [idx, timing] of timingByLogical) {
        timingByLogical.set(idx, {
          startedAtMs: timing.startedAtMs + pauseDeltaMs,
          durationMs: timing.durationMs,
        });
      }
    }
    nativePaused = false;
    pausedAtMs = null;
    playheadSeq += 1;
    publish(buildSnapshot("playing", snapshot.index, snapshot.rate, null));
    return true;
  }

  async function applyAppend(
    segments: readonly QueuedSpeechSegment[],
    closed: boolean | undefined,
    seq: number,
  ): Promise<void> {
    if (disposed || seq !== opSeq || activeUtterance === null) return;
    for (let k = 0; k < pushedLogicalIndices.length; k += 1) {
      const logicalIdx = pushedLogicalIndices[k]!;
      if (segments[logicalIdx]?.id !== pushedSegmentIds[k]) {
        const anchorId = snapshot.segmentId;
        const anchorIdx = anchorId ? segments.findIndex((s) => s.id === anchorId) : -1;
        const restartFrom = anchorIdx >= 0 ? anchorIdx : snapshot.index;
        await startTurn(segments, restartFrom, snapshot.rate, {
          closed: closed ?? turnClosed,
        });
        return;
      }
    }
    activeSegments = [...segments];
    const utt = activeUtterance;
    if (segments.length > scannedThrough) {
      try {
        await pushSlice(segments, scannedThrough, seq, utt);
      } catch (err) {
        if (disposed || seq !== opSeq) return;
        activeUtterance = null;
        clearStartupTimer();
        void bridge.invoke(SPEAK_STOP, { utterance: utt }).catch(() => {});
        publish(
          buildSnapshot(
            "error",
            snapshot.index,
            snapshot.rate,
            err instanceof Error ? err.message : String(err),
          ),
        );
        return;
      }
    }
    if (disposed || seq !== opSeq || activeUtterance !== utt) return;
    if (closed && !turnClosed) {
      turnClosed = true;
      await bridge.invoke(SPEAK_CLOSE, { utterance: utt }).catch(() => {});
    }
  }

  function consumePendingAppend(): {
    segments: readonly QueuedSpeechSegment[];
    closed?: boolean;
  } | null {
    const queued = pendingAppend;
    pendingAppend = null;
    return queued;
  }

  async function startTurn(
    segments: readonly QueuedSpeechSegment[],
    startIndex: number,
    rate: PlaybackRate,
    opts: { closed?: boolean } = {},
  ): Promise<void> {
    if (disposed) return;
    const seq = ++opSeq;
    const prevUtt = activeUtterance;
    activeUtterance = null;
    starting = true;
    pendingAppend = null;
    nativePaused = false;
    pausedAtMs = null;
    resumeAfterInterruption = false;
    pausedByRoute = false;
    pauseRequested = false;
    clearStartupTimer();
    playheadSeq += 1;

    if (prevUtt !== null) {
      await bridge.invoke(SPEAK_STOP, { utterance: prevUtt }).catch(() => {});
      if (disposed || seq !== opSeq) {
        starting = false;
        return;
      }
    }

    activeSegments = [...segments];
    pushedLogicalIndices = [];
    pushedSegmentIds = [];
    timingByLogical.clear();
    turnClosed = opts.closed ?? true;

    const rawStart = Number.isFinite(startIndex) ? Math.floor(startIndex) : 0;
    const bounded = Math.max(0, rawStart);
    scannedThrough = Math.min(bounded, segments.length);

    try {
      await ensureSubscribed();
      if (disposed || seq !== opSeq) {
        starting = false;
        return;
      }

      const batch: string[] = [];
      for (let i = bounded; i < segments.length; i += 1) {
        const spoken = prepareTextForSpeech(segments[i]!.spokenText);
        if (!spoken) continue;
        batch.push(spoken);
        pushedLogicalIndices.push(i);
        pushedSegmentIds.push(segments[i]!.id);
      }
      scannedThrough = segments.length;

      if (batch.length === 0) {
        starting = false;
        activeUtterance = null;
        if (turnClosed) {
          publish(buildSnapshot("finished", segments.length, rate, null));
          options.onFinished?.();
        } else {
          const waitIdx = segments.length;
          nextWaitLogicalIdx = waitIdx;
          publish(buildSnapshot("waiting", waitIdx, rate, null));
          options.onWaiting?.(waitIdx);
        }
        return;
      }

      const firstIdx = pushedLogicalIndices[0]!;
      const utterance = await bridge.invoke<number>(SPEAK_BEGIN, { rate });
      if (disposed || seq !== opSeq) {
        starting = false;
        void bridge.invoke(SPEAK_STOP, { utterance }).catch(() => {});
        return;
      }

      activeUtterance = utterance;
      armStartupTimer(seq, firstIdx, rate);
      publish(buildSnapshot("playing", firstIdx, rate, null));
      const firstId = segmentIdAt(firstIdx);
      if (firstId) options.onSegmentStart?.(firstIdx, firstId);

      await bridge.invoke<number>(SPEAK_PUSH_BATCH, { texts: batch, utterance });
      if (disposed || seq !== opSeq) {
        starting = false;
        return;
      }

      starting = false;
      const queued = consumePendingAppend();
      if (queued) {
        await applyAppend(queued.segments, queued.closed, seq);
        if (disposed || seq !== opSeq) return;
      }

      if (turnClosed && activeUtterance === utterance) {
        await bridge.invoke(SPEAK_CLOSE, { utterance });
      }
    } catch (err) {
      starting = false;
      pendingAppend = null;
      clearStartupTimer();
      if (disposed || seq !== opSeq) return;
      const failedUtt = activeUtterance;
      activeUtterance = null;
      if (failedUtt !== null) {
        void bridge.invoke(SPEAK_STOP, { utterance: failedUtt }).catch(() => {});
      }
      publish(
        buildSnapshot(
          "error",
          snapshot.index,
          rate,
          err instanceof Error ? err.message : String(err),
        ),
      );
    }
  }

  return {
    async start(segments, startIndex, rate, opts = {}) {
      if (disposed) return;
      const targetSegmentId = segments[startIndex]?.id ?? null;
      if (
        nativePaused &&
        activeUtterance !== null &&
        startIndex === snapshot.index &&
        rate === snapshot.rate &&
        targetSegmentId !== null &&
        targetSegmentId === snapshot.segmentId &&
        !(turnClosed && opts.closed === false)
      ) {
        const resumed = await resumeInternal();
        if (resumed) {
          if (
            !disposed &&
            activeUtterance !== null &&
            (segments.length > scannedThrough || (opts.closed && !turnClosed))
          ) {
            await applyAppend(segments, opts.closed, opSeq);
          }
          return;
        }
      }
      await startTurn(segments, startIndex, rate, opts);
    },

    async append(segments, opts = {}) {
      if (disposed) return;
      if (starting) {
        pendingAppend = { segments: [...segments], closed: opts.closed };
        return;
      }
      if (activeUtterance === null) return;
      await applyAppend(segments, opts.closed, opSeq);
    },

    pause: (opts) => pauseInternal(true, Boolean(opts?.hardStop)),

    resume: () => resumeInternal(),

    async stop() {
      if (disposed) return;
      const seq = ++opSeq;
      resumeAfterInterruption = false;
      starting = false;
      pendingAppend = null;
      nativePaused = false;
      pausedAtMs = null;
      clearStartupTimer();
      const prevUtt = activeUtterance;
      pauseRequested = prevUtt !== null;
      activeUtterance = null;
      pausedByRoute = false;
      activeSegments = [];
      pushedLogicalIndices = [];
      pushedSegmentIds = [];
      timingByLogical.clear();
      playheadSeq += 1;
      if (prevUtt !== null) {
        await bridge.invoke(SPEAK_STOP, { utterance: prevUtt }).catch(() => {});
      }
      if (disposed || seq !== opSeq) return;
      pauseRequested = false;
      publish(buildSnapshot("idle", 0, snapshot.rate, null));
      await bridge
        .invoke(SET_NOW_PLAYING, { title: null, playing: false, rate: snapshot.rate })
        .catch(() => {});
    },

    async syncFromNative() {
      if (disposed || activeUtterance === null || nativePaused) return;
      const uttBefore = activeUtterance;
      const seqBefore = playheadSeq;
      let pos: NativeSpeechPosition;
      try {
        pos = await bridge.invoke<NativeSpeechPosition>(SPEAK_POSITION);
      } catch {
        return;
      }
      if (disposed || activeUtterance !== uttBefore || playheadSeq !== seqBefore) return;
      if (!pos.speaking || pos.utterance !== uttBefore || pos.index < 0) return;
      const logicalIdx = pushedLogicalIndices[pos.index];
      if (logicalIdx === undefined || logicalIdx < snapshot.index) return;
      if (Number.isFinite(pos.playedMs) && pos.playedMs > 0) {
        const existing = timingByLogical.get(logicalIdx);
        if (existing) {
          timingByLogical.set(logicalIdx, {
            startedAtMs: Math.min(existing.startedAtMs, clock.now() - pos.playedMs),
            durationMs: existing.durationMs,
          });
        }
      }
      const changed = logicalIdx !== snapshot.index;
      publish(buildSnapshot("playing", logicalIdx, snapshot.rate, null));
      if (changed) {
        const id = segmentIdAt(logicalIdx);
        if (id) options.onSegmentStart?.(logicalIdx, id);
      }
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
      resumeAfterInterruption = false;
      starting = false;
      pendingAppend = null;
      nativePaused = false;
      pausedAtMs = null;
      clearStartupTimer();
      const prevUtt = activeUtterance;
      activeUtterance = null;
      disposed = true;
      listeners.clear();
      const sSub = speechSub;
      const pSub = playheadSub;
      speechSub = null;
      playheadSub = null;
      if (prevUtt !== null) {
        void bridge.invoke(SPEAK_STOP, { utterance: prevUtt }).catch(() => {});
      }
      await bridge
        .invoke(SET_NOW_PLAYING, { title: null, playing: false, rate: snapshot.rate })
        .catch(() => {});
      void sSub?.unregister().catch(() => {});
      void pSub?.unregister().catch(() => {});
    },
  };
}
