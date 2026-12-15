import { invoke } from "@tauri-apps/api/core";
import { currentPlatform, hasNativeSpeech } from "../platform/app/platform";
import {
  startTtsEngineDownload,
  ttsEngineStatus,
  type TtsEngineBridge,
  type TtsEnginesStatus,
} from "./tts-engine";

// plugins/voice-engine/moss-nano-onnx/src/manifest.rs total (10 files).
export const FALLBACK_TOTAL_BYTES = 362_420_402;
// Android listening models: Qwen3-ASR + mmproj + Silero + Smart Turn.
export const ANDROID_LISTEN_TOTAL_BYTES = 484_216_288 + 214_392_480 + 2_327_524 + 8_679_182;
export const POLL_MS = 1000;

export type VoiceGateSource = "call" | "audiobook" | "radio";
export type VoiceReadinessPhase =
  | "idle"
  | "prompt"
  | "starting"
  | "downloading"
  | "failed"
  | "ready";

export interface VoiceReadinessRequest {
  source: VoiceGateSource;
  onReady?: () => void;
}

export interface VoiceReadinessSnapshot {
  readonly phase: VoiceReadinessPhase;
  readonly source: VoiceGateSource | null;
  readonly dialogOpen: boolean;
  readonly minimized: boolean;
  readonly percent: number;
  readonly haveMB: number;
  readonly totalMB: number;
  readonly resumable: boolean;
  readonly includesListening: boolean;
  readonly currentFile: string | null;
  readonly error: string | null;
  readonly hasPendingAction: boolean;
}

export interface VoiceReadinessClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface VoiceReadinessDeps {
  bridge?: TtsEngineBridge;
  hasNativeSpeech?: () => boolean;
  platform?: () => string;
  clock?: VoiceReadinessClock;
  pollMs?: number;
}

export interface VoiceReadinessController {
  getSnapshot(): VoiceReadinessSnapshot;
  subscribe(fn: () => void): () => void;
  checkReady(): Promise<boolean>;
  ensureReady(request: VoiceReadinessRequest): Promise<boolean>;
  startDownload(): Promise<void>;
  minimize(): void;
  expand(): void;
  cancelPrompt(): void;
  continuePending(): void;
  dismiss(): void;
  reset(): void;
}

const defaultBridge: TtsEngineBridge = {
  invoke: (command, args) => invoke(command, args),
};

function megabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

function percentOf(have: number, total: number, ready: boolean): number {
  if (ready) return 100;
  if (total <= 0) return 0;
  return Math.min(99, Math.floor((have / total) * 100));
}

function initialSnapshot(includesListening: boolean): VoiceReadinessSnapshot {
  const totalBytes = includesListening
    ? FALLBACK_TOTAL_BYTES + ANDROID_LISTEN_TOTAL_BYTES
    : FALLBACK_TOTAL_BYTES;
  return {
    phase: "idle",
    source: null,
    dialogOpen: false,
    minimized: false,
    percent: 0,
    haveMB: 0,
    totalMB: megabytes(totalBytes),
    resumable: false,
    includesListening,
    currentFile: null,
    error: null,
    hasPendingAction: false,
  };
}

export function createVoiceReadiness(deps: VoiceReadinessDeps = {}): VoiceReadinessController {
  const bridge = deps.bridge ?? defaultBridge;
  const nativeSpeech = deps.hasNativeSpeech ?? hasNativeSpeech;
  const getPlatform = deps.platform ?? currentPlatform;
  const clock: VoiceReadinessClock = deps.clock ?? globalThis;
  const pollMs = deps.pollMs ?? POLL_MS;

  const isAndroid = () => getPlatform() === "android";

  let timer: unknown = null;
  let polling = false;
  let epoch = 0;
  let pendingAction: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let snapshot: VoiceReadinessSnapshot = initialSnapshot(isAndroid());

  function clearTimer(): void {
    polling = false;
    if (timer !== null) {
      clock.clearTimeout(timer);
      timer = null;
    }
  }

  function publish(next: VoiceReadinessSnapshot): void {
    snapshot = next;
    for (const fn of [...listeners]) fn();
  }

  function isStatusReady(status: TtsEnginesStatus): boolean {
    if (!status.latestReady && !status.usingLegacy) return false;
    return !isAndroid() || status.listenReady;
  }

  function isStatusDownloading(status: TtsEnginesStatus): boolean {
    return status.mossNano.running || (isAndroid() && status.kokoro.running);
  }

  function statusError(status: TtsEnginesStatus): string | null {
    return status.mossNano.error ?? (isAndroid() ? status.kokoro.error : null) ?? null;
  }

  function computeProgress(status: TtsEnginesStatus | null): {
    percent: number;
    haveMB: number;
    totalMB: number;
    resumable: boolean;
    includesListening: boolean;
    currentFile: string | null;
  } {
    const android = isAndroid();
    const ready = status ? isStatusReady(status) : false;
    if (!status) {
      const total = android
        ? FALLBACK_TOTAL_BYTES + ANDROID_LISTEN_TOTAL_BYTES
        : FALLBACK_TOTAL_BYTES;
      return {
        percent: 0,
        haveMB: 0,
        totalMB: megabytes(total),
        resumable: false,
        includesListening: android,
        currentFile: null,
      };
    }

    const mossTotal = status.mossNano.totalBytes > 0 ? status.mossNano.totalBytes : FALLBACK_TOTAL_BYTES;
    const mossHave = status.mossNano.haveBytes;
    const listenTotal = android
      ? status.listenTotalBytes > 0
        ? status.listenTotalBytes
        : ANDROID_LISTEN_TOTAL_BYTES
      : 0;
    const listenHave = android ? status.listenHaveBytes : 0;
    const total = mossTotal + listenTotal;
    const have = Math.min(mossHave + listenHave, total);
    const currentFile = status.mossNano.current ?? (android ? status.kokoro.current : null);
    return {
      percent: percentOf(have, total, ready),
      haveMB: megabytes(have),
      totalMB: megabytes(total),
      resumable: have > 0 && !ready,
      includesListening: android,
      currentFile,
    };
  }

  function resetToIdle(): void {
    clearTimer();
    pendingAction = null;
    publish(initialSnapshot(isAndroid()));
  }

  function handleReadyStatus(status: TtsEnginesStatus): void {
    clearTimer();
    const cb = pendingAction;
    if (snapshot.dialogOpen && !snapshot.minimized) {
      pendingAction = null;
      publish(initialSnapshot(isAndroid()));
      cb?.();
      return;
    }
    const progress = computeProgress(status);
    publish({
      phase: "ready",
      source: snapshot.source,
      dialogOpen: false,
      minimized: true,
      percent: 100,
      haveMB: progress.totalMB,
      totalMB: progress.totalMB,
      resumable: false,
      includesListening: progress.includesListening,
      currentFile: null,
      error: null,
      hasPendingAction: Boolean(cb),
    });
  }

  function schedulePoll(runEpoch: number): void {
    clearTimer();
    polling = true;
    timer = clock.setTimeout(() => {
      void pollOnce(runEpoch);
    }, pollMs);
  }

  async function pollOnce(runEpoch: number): Promise<void> {
    if (!polling || runEpoch !== epoch) return;
    let status: TtsEnginesStatus;
    try {
      status = await ttsEngineStatus(bridge);
    } catch (err) {
      if (!polling || runEpoch !== epoch) return;
      clearTimer();
      publish({
        ...snapshot,
        phase: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    if (!polling || runEpoch !== epoch) return;

    if (isStatusReady(status)) {
      handleReadyStatus(status);
      return;
    }

    const progress = computeProgress(status);
    if (isStatusDownloading(status)) {
      publish({
        phase: "downloading",
        source: snapshot.source,
        dialogOpen: snapshot.dialogOpen,
        minimized: snapshot.minimized,
        ...progress,
        error: null,
        hasPendingAction: Boolean(pendingAction),
      });
      schedulePoll(runEpoch);
      return;
    }

    clearTimer();
    publish({
      phase: "failed",
      source: snapshot.source,
      dialogOpen: snapshot.dialogOpen,
      minimized: snapshot.minimized,
      ...progress,
      error: statusError(status) ?? "Download stopped.",
      hasPendingAction: Boolean(pendingAction),
    });
  }

  return {
    getSnapshot: () => snapshot,

    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },

    async checkReady(): Promise<boolean> {
      if (!nativeSpeech()) return true;
      try {
        const status = await ttsEngineStatus(bridge);
        return isStatusReady(status);
      } catch {
        return true;
      }
    },

    async ensureReady(request): Promise<boolean> {
      if (!nativeSpeech()) return true;
      let status: TtsEnginesStatus;
      try {
        status = await ttsEngineStatus(bridge);
      } catch {
        return true;
      }

      if (isStatusReady(status)) {
        if (snapshot.phase !== "idle") resetToIdle();
        return true;
      }

      pendingAction = request.onReady ?? null;
      const progress = computeProgress(status);
      if (isStatusDownloading(status)) {
        publish({
          phase: "downloading",
          source: request.source,
          dialogOpen: true,
          minimized: false,
          ...progress,
          error: null,
          hasPendingAction: Boolean(pendingAction),
        });
        if (!polling) schedulePoll(epoch);
        return false;
      }

      const err = statusError(status);
      publish({
        phase: err ? "failed" : "prompt",
        source: request.source,
        dialogOpen: true,
        minimized: false,
        ...progress,
        error: err,
        hasPendingAction: Boolean(pendingAction),
      });
      return false;
    },

    async startDownload(): Promise<void> {
      if (snapshot.phase === "starting" || snapshot.phase === "downloading") {
        if (!polling) schedulePoll(epoch);
        return;
      }

      const runEpoch = ++epoch;
      clearTimer();
      publish({
        ...snapshot,
        phase: "starting",
        error: null,
      });

      let status: TtsEnginesStatus;
      try {
        status = await startTtsEngineDownload(bridge, { engine: "moss-nano" });
      } catch (err) {
        if (runEpoch !== epoch) return;
        publish({
          ...snapshot,
          phase: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      if (runEpoch !== epoch) return;

      if (isStatusReady(status)) {
        handleReadyStatus(status);
        return;
      }

      const progress = computeProgress(status);
      publish({
        phase: "downloading",
        source: snapshot.source,
        dialogOpen: snapshot.dialogOpen,
        minimized: snapshot.minimized,
        ...progress,
        error: null,
        hasPendingAction: Boolean(pendingAction),
      });
      schedulePoll(runEpoch);
    },

    minimize(): void {
      if (snapshot.phase === "prompt") {
        resetToIdle();
        return;
      }
      if (snapshot.phase === "idle") return;
      publish({
        ...snapshot,
        dialogOpen: false,
        minimized: true,
      });
    },

    expand(): void {
      if (snapshot.phase === "idle") return;
      publish({
        ...snapshot,
        dialogOpen: true,
        minimized: false,
      });
    },

    cancelPrompt(): void {
      if (snapshot.phase === "starting" || snapshot.phase === "downloading") {
        publish({
          ...snapshot,
          dialogOpen: false,
          minimized: true,
        });
        return;
      }
      resetToIdle();
    },

    continuePending(): void {
      const cb = pendingAction;
      resetToIdle();
      cb?.();
    },

    dismiss(): void {
      epoch += 1;
      resetToIdle();
    },

    reset(): void {
      epoch += 1;
      resetToIdle();
    },
  };
}

export const voiceReadiness: VoiceReadinessController = createVoiceReadiness();

export function resetVoiceReadiness(): void {
  voiceReadiness.reset();
}
