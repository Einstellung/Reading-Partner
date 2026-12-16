import type { VisualGuidedStep, VisualSemanticState } from "../contract";
import { createLongSpeechSession, type LongSpeechSession } from "../../voice/long-speech";

export type GuidedPlaybackStatus = "idle" | "playing" | "paused" | "finished";
export type GuidedSpeechMode = "voice" | "captions";
export type GuidedPauseReason = "manual" | "user-interaction" | "ask-step";

export interface GuidedSpeechCallbacks {
  onStepStart(index: number): void;
  onFinished(): void;
  onFallbackToCaptions?(): void;
}

export interface GuidedSpeechDriver {
  readonly mode: GuidedSpeechMode;
  start(
    steps: readonly VisualGuidedStep[],
    startIndex: number,
    callbacks: GuidedSpeechCallbacks,
  ): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}

export interface GuidedWalkthroughSnapshot {
  readonly status: GuidedPlaybackStatus;
  readonly stepIndex: number;
  readonly currentStep: VisualGuidedStep | null;
  readonly totalSteps: number;
  readonly speechMode: GuidedSpeechMode;
  readonly pauseReason: GuidedPauseReason | null;
}

export interface GuidedWalkthroughOptions {
  steps: readonly VisualGuidedStep[];
  initialStepId?: string;
  onApplyStep?: (step: VisualGuidedStep, index: number, targetState: VisualSemanticState) => void;
  speechDriver?: GuidedSpeechDriver;
}

const HAN_RE = /\p{Script=Han}/gu;

/** Estimate comfortable reading time for one guided narration caption. */
export function estimateCaptionDurationMs(narration: string): number {
  const hanCount = narration.match(HAN_RE)?.length ?? 0;
  const otherCount = Math.max(0, narration.replace(/\s+/g, "").length - hanCount);
  const raw = 1200 + hanCount * 220 + otherCount * 65;
  return Math.max(2600, Math.min(9000, Math.round(raw)));
}

/** Combine a step's explicit state patch, seek progress, highlight, and id into one semantic state. */
export function targetStateForStep(step: VisualGuidedStep): VisualSemanticState {
  const base: VisualSemanticState = {
    ...(step.state ?? {}),
    stepId: step.id,
  };
  if (step.seek !== undefined && base.progress === undefined) {
    base.progress = step.seek;
  }
  if (step.highlight !== undefined && base.highlight === undefined) {
    base.highlight = step.highlight;
  }
  if (base.observation === undefined) {
    base.observation = step.takeaway;
  }
  return base;
}

export interface TimedCaptionDriverOptions {
  durationForStep?: (step: VisualGuidedStep) => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

/** Deterministic timed-caption fallback driver when native TTS is unavailable. */
export function createTimedCaptionDriver(
  options: TimedCaptionDriverOptions = {},
): GuidedSpeechDriver {
  const durationForStep = options.durationForStep ?? ((step) => estimateCaptionDurationMs(step.narration));
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

  let timer: ReturnType<typeof setTimeout> | null = null;
  let runId = 0;

  function cancel() {
    runId += 1;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  return {
    mode: "captions",
    async start(steps, startIndex, callbacks) {
      cancel();
      if (steps.length === 0) {
        callbacks.onFinished();
        return;
      }
      const token = runId;
      let index = Math.max(0, Math.min(steps.length - 1, startIndex));

      const advance = () => {
        if (token !== runId) return;
        callbacks.onStepStart(index);
        const step = steps[index];
        const delay = Math.max(20, durationForStep(step));
        timer = setTimer(() => {
          timer = null;
          if (token !== runId) return;
          index += 1;
          if (index >= steps.length) {
            callbacks.onFinished();
          } else {
            advance();
          }
        }, delay);
      };

      advance();
    },
    async stop() {
      cancel();
    },
    async dispose() {
      cancel();
    },
  };
}

function hasNativeTauriVoice(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Default guided speech driver: uses native LongSpeechSession when running inside
 * Tauri, and seamlessly falls back to timed caption progression whenever TTS is
 * unavailable or fails to initialize.
 */
export function createDefaultGuidedSpeechDriver(
  fallback: GuidedSpeechDriver = createTimedCaptionDriver(),
  createSession: typeof createLongSpeechSession = createLongSpeechSession,
): GuidedSpeechDriver {
  let nativeSession: LongSpeechSession | null = null;
  let nativeUnsub: (() => void) | null = null;
  let mode: GuidedSpeechMode = hasNativeTauriVoice() ? "voice" : "captions";
  let runId = 0;
  let usingFallback = !hasNativeTauriVoice();

  async function stopNative() {
    nativeUnsub?.();
    nativeUnsub = null;
    const session = nativeSession;
    nativeSession = null;
    if (session) {
      await session.stop().catch(() => {});
      await session.dispose().catch(() => {});
    }
  }

  return {
    get mode() {
      return mode;
    },
    async start(steps, startIndex, callbacks) {
      const token = ++runId;
      await Promise.all([stopNative(), fallback.stop()]);
      if (token !== runId) return;

      if (!hasNativeTauriVoice()) {
        usingFallback = true;
        mode = "captions";
        await fallback.start(steps, startIndex, callbacks);
        return;
      }

      usingFallback = false;
      mode = "voice";
      let currentIndex = startIndex;
      let fellBack = false;

      const switchToFallback = () => {
        if (fellBack || token !== runId) return;
        fellBack = true;
        usingFallback = true;
        mode = "captions";
        callbacks.onFallbackToCaptions?.();
        void stopNative();
        void fallback.start(steps, currentIndex, callbacks);
      };

      try {
        const session = createSession({
          startupTimeoutMs: 4_000,
          onSegmentStart: (idx) => {
            if (token !== runId || fellBack) return;
            currentIndex = idx;
            callbacks.onStepStart(idx);
          },
          onFinished: () => {
            if (token !== runId || fellBack) return;
            callbacks.onFinished();
          },
        });
        nativeSession = session;
        nativeUnsub = session.subscribe(() => {
          if (token !== runId || fellBack) return;
          const snap = session.getSnapshot();
          if (snap.status === "error") switchToFallback();
        });
        const segments = steps.map((step) => ({ id: step.id, spokenText: step.narration }));
        await session.start(segments, startIndex, 1, { closed: true });
        if (token === runId && !fellBack && session.getSnapshot().status === "error") {
          switchToFallback();
        }
      } catch {
        switchToFallback();
      }
    },
    async stop() {
      runId += 1;
      await Promise.all([stopNative(), fallback.stop()]);
    },
    async dispose() {
      runId += 1;
      await Promise.all([stopNative(), usingFallback ? fallback.dispose() : fallback.stop()]);
    },
  };
}

export function createGuidedWalkthrough(options: GuidedWalkthroughOptions) {
  const steps = [...options.steps];
  const driver = options.speechDriver ?? createDefaultGuidedSpeechDriver();
  const listeners = new Set<() => void>();

  const initialIdx = options.initialStepId
    ? Math.max(0, steps.findIndex((step) => step.id === options.initialStepId))
    : 0;

  let disposed = false;
  let playToken = 0;
  let snapshot: GuidedWalkthroughSnapshot = {
    status: "idle",
    stepIndex: steps.length > 0 ? initialIdx : 0,
    currentStep: steps[initialIdx] ?? null,
    totalSteps: steps.length,
    speechMode: driver.mode,
    pauseReason: null,
  };

  function emit(next: Partial<GuidedWalkthroughSnapshot>) {
    const stepIndex = next.stepIndex ?? snapshot.stepIndex;
    snapshot = {
      ...snapshot,
      ...next,
      stepIndex,
      currentStep: steps[stepIndex] ?? null,
      totalSteps: steps.length,
    };
    for (const listener of [...listeners]) listener();
  }

  function applyStep(index: number) {
    const step = steps[index];
    if (!step) return;
    options.onApplyStep?.(step, index, targetStateForStep(step));
  }

  async function pause(reason: GuidedPauseReason = "manual") {
    if (disposed) return;
    playToken += 1;
    await driver.stop();
    if (disposed) return;
    if (snapshot.status === "playing" || reason === "user-interaction") {
      emit({ status: "paused", pauseReason: reason });
    }
  }

  async function play(fromIndex?: number) {
    if (disposed || steps.length === 0) return;
    const token = ++playToken;
    const rawIndex = fromIndex !== undefined
      ? fromIndex
      : snapshot.status === "finished"
        ? 0
        : snapshot.stepIndex;
    const startIndex = Math.max(0, Math.min(steps.length - 1, rawIndex));

    emit({
      status: "playing",
      stepIndex: startIndex,
      speechMode: driver.mode,
      pauseReason: null,
    });
    applyStep(startIndex);

    let lastApplied = startIndex;
    await driver.start(steps, startIndex, {
      onStepStart: (idx) => {
        if (disposed || token !== playToken) return;
        const clamped = Math.max(0, Math.min(steps.length - 1, idx));
        emit({ stepIndex: clamped, speechMode: driver.mode });
        if (clamped !== lastApplied) {
          lastApplied = clamped;
          applyStep(clamped);
        }
      },
      onFinished: () => {
        if (disposed || token !== playToken) return;
        emit({ status: "finished", pauseReason: null });
      },
      onFallbackToCaptions: () => {
        if (disposed || token !== playToken) return;
        emit({ speechMode: "captions" });
      },
    });
  }

  async function goTo(index: number) {
    if (disposed || steps.length === 0) return;
    const clamped = Math.max(0, Math.min(steps.length - 1, index));
    const wasPlaying = snapshot.status === "playing";
    if (wasPlaying) {
      await play(clamped);
      return;
    }
    playToken += 1;
    await driver.stop();
    if (disposed) return;
    emit({
      status: snapshot.status === "finished" ? "paused" : snapshot.status,
      stepIndex: clamped,
      pauseReason: snapshot.status === "paused" ? "manual" : null,
    });
    applyStep(clamped);
  }

  return {
    play,
    pause,
    async toggle() {
      if (snapshot.status === "playing") await pause("manual");
      else await play();
    },
    goTo,
    next() {
      return goTo(snapshot.stepIndex + 1);
    },
    prev() {
      return goTo(snapshot.stepIndex - 1);
    },
    /** Called when the user drags a slider or clicks inside the visual directly. */
    notifyUserInteraction(state?: VisualSemanticState) {
      if (disposed) return;
      const matched = state?.stepId
        ? steps.findIndex((step) => step.id === state.stepId)
        : -1;
      if (snapshot.status === "playing") {
        playToken += 1;
        void driver.stop();
        emit({
          status: "paused",
          pauseReason: "user-interaction",
          ...(matched >= 0 ? { stepIndex: matched } : {}),
        });
      } else if (matched >= 0 && matched !== snapshot.stepIndex) {
        emit({ stepIndex: matched });
      }
    },
    /** Pause walkthrough without resetting diagram state so the user can ask about this step. */
    askCurrentStep() {
      if (snapshot.status === "playing") {
        playToken += 1;
        void driver.stop();
        emit({ status: "paused", pauseReason: "ask-step" });
      }
      return {
        step: snapshot.currentStep,
        stepIndex: snapshot.stepIndex,
      };
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      playToken += 1;
      listeners.clear();
      await driver.dispose();
    },
  };
}

export type GuidedWalkthroughController = ReturnType<typeof createGuidedWalkthrough>;
