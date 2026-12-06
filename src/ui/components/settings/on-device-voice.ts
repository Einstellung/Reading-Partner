// The "On-device voice" row of the Voice output section on iOS and of the Voice
// call section on Android: downloads/verifies the latest MOSS-TTS-Nano voice
// pack (+ Android listening models), checks Hugging Face for model updates, and
// offers one-click "Replace with latest" when an older/legacy pack is installed.

import {
  checkTtsEngineUpdate,
  startTtsEngineDownload,
  ttsEngineStatus,
  type TtsEngineBridge,
  type TtsEnginesStatus,
} from "../../../ai/voice/tts-engine";
import { currentPlatform } from "../../../platform/app/platform";

// plugins/voice-engine/moss-nano-onnx/src/manifest.rs total (10 files).
export const FALLBACK_TOTAL_BYTES = 362_420_402;

// Android listening models: Qwen3-ASR 484,216,288 + mmproj 214,392,480
// + Silero 2,327,524 + Smart Turn int8 8,679,182.
export const ANDROID_LISTEN_TOTAL_BYTES = 484_216_288 + 214_392_480 + 2_327_524 + 8_679_182;

// Total initial Android download: MOSS-Nano (362,420,402) + listening pack (709,615,474).
export const ANDROID_FALLBACK_TOTAL_BYTES = FALLBACK_TOTAL_BYTES + ANDROID_LISTEN_TOTAL_BYTES;

export function isCallVoice(host: string = currentPlatform()): boolean {
  return host === "android";
}

export function fallbackTotalBytes(host: string = currentPlatform()): number {
  return isCallVoice(host) ? ANDROID_FALLBACK_TOTAL_BYTES : FALLBACK_TOTAL_BYTES;
}

export function voiceReady(status: TtsEnginesStatus | null): boolean {
  if (!status) return false;
  if (!status.latestReady && !status.usingLegacy) return false;
  return !isCallVoice() || status.listenReady;
}

export function voiceBytes(status: TtsEnginesStatus): { have: number; total: number } {
  const mossTotal = status.mossNano.totalBytes > 0 ? status.mossNano.totalBytes : FALLBACK_TOTAL_BYTES;
  const mossHave = status.mossNano.haveBytes;
  if (!isCallVoice()) {
    return { have: Math.min(mossHave, mossTotal), total: mossTotal };
  }
  const listenTotal =
    status.listenTotalBytes > 0 ? status.listenTotalBytes : ANDROID_LISTEN_TOTAL_BYTES;
  const listenHave = status.listenHaveBytes;
  const total = mossTotal + listenTotal;
  const have = mossHave + listenHave;
  return { have: Math.min(have, total), total };
}

export type VoiceRowView =
  | { kind: "idle"; totalMB: number; resumable: boolean; percent: number }
  | { kind: "starting"; totalMB: number }
  | { kind: "downloading"; percent: number; haveMB: number; totalMB: number; replacing: boolean }
  | { kind: "update-available"; updateMB: number; totalMB: number; legacy: boolean }
  | { kind: "failed"; error: string; percent: number; haveMB: number; totalMB: number; replacing: boolean }
  | { kind: "ready" };

export function megabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

export function percentOf(have: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(99, Math.floor((have / total) * 100));
}

export function voiceRowView(
  status: TtsEnginesStatus | null,
  opts: { startError?: string | null; starting?: boolean } = {},
): VoiceRowView {
  const bytes = status ? voiceBytes(status) : { have: 0, total: fallbackTotalBytes() };
  const totalMB = megabytes(bytes.total);
  const percent = percentOf(bytes.have, bytes.total);
  const haveMB = megabytes(bytes.have);

  if (!status) {
    if (opts.startError) {
      return { kind: "failed", error: opts.startError, percent: 0, haveMB: 0, totalMB, replacing: false };
    }
    if (opts.starting) return { kind: "starting", totalMB };
    return { kind: "idle", totalMB, resumable: false, percent: 0 };
  }

  const call = isCallVoice();
  const hasInstalled = status.latestReady || status.usingLegacy;
  const running = status.mossNano.running || (call && status.kokoro.running);
  if (running) {
    return { kind: "downloading", percent, haveMB, totalMB, replacing: hasInstalled };
  }
  if (opts.starting) return { kind: "starting", totalMB };

  const error = opts.startError ?? status.mossNano.error ?? (call ? status.kokoro.error : null);
  if (error) {
    return { kind: "failed", error, percent, haveMB, totalMB, replacing: hasInstalled };
  }

  const listenOk = !call || status.listenReady;
  if (status.latestReady && !status.updateAvailable && listenOk) {
    return { kind: "ready" };
  }

  if (hasInstalled && (status.updateAvailable || status.usingLegacy) && listenOk) {
    const rawUpdate = status.updateBytes > 0 ? status.updateBytes : status.mossNano.totalBytes;
    const updateMB = Math.max(1, megabytes(rawUpdate || FALLBACK_TOTAL_BYTES));
    return {
      kind: "update-available",
      updateMB,
      totalMB,
      legacy: status.usingLegacy,
    };
  }

  return { kind: "idle", totalMB, resumable: bytes.have > 0, percent };
}

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const POLL_MS = 1000;

export interface VoicePoller {
  kick(): void;
  start(): Promise<void>;
  stop(): void;
}

function isRunning(s: TtsEnginesStatus): boolean {
  return s.mossNano.running || (isCallVoice() && s.kokoro.running);
}

export function createVoicePoller(
  bridge: TtsEngineBridge,
  onStatus: (s: TtsEnginesStatus) => void,
  onError: (message: string) => void,
  clock: Clock = globalThis,
): VoicePoller {
  let timer: unknown = null;
  let stopped = false;
  let generation = 0;
  let checkedRemote = false;

  const clear = () => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };

  const read = async (gen: number) => {
    let s: TtsEnginesStatus;
    try {
      s = await ttsEngineStatus(bridge);
    } catch {
      return;
    }
    if (stopped || gen !== generation) return;
    onStatus(s);

    if (!checkedRemote && !isRunning(s)) {
      checkedRemote = true;
      void checkTtsEngineUpdate(bridge)
        .then((updated) => {
          if (stopped || gen !== generation) return;
          onStatus(updated);
        })
        .catch(() => {});
    }

    if (isRunning(s)) {
      timer = clock.setTimeout(() => void read(gen), POLL_MS);
    }
  };

  const kick = () => {
    if (stopped) return;
    clear();
    generation += 1;
    void read(generation);
  };

  return {
    kick,
    async start() {
      if (stopped) return;
      checkedRemote = true;
      try {
        const s = await startTtsEngineDownload(bridge, { engine: "moss-nano" });
        if (stopped) return;
        onStatus(s);
      } catch (e) {
        if (!stopped) onError(e instanceof Error ? e.message : String(e));
        return;
      }
      kick();
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}
