// Pluggable on-device TTS engine bridge (`MOSS-TTS-Nano` + legacy `Kokoro`).
// Every function accepts a `TtsEngineBridge` parameter so all command shapes
// and state transitions can be tested directly under `bun`.

import type { KokoroStatus, KokoroVariant } from "./kokoro";

export const TTS_ENGINE_COMMANDS = {
  status: "plugin:voice|tts_engine_status",
  checkUpdate: "plugin:voice|tts_engine_check_update",
  select: "plugin:voice|tts_engine_select",
  download: "plugin:voice|tts_engine_download",
  benchMossNano: "plugin:voice|moss_nano_bench",
} as const;

export type TtsEngineId = "moss-nano" | "kokoro";

export interface MossNanoSource {
  hfHost: string;
  ttsRepo: string;
  ttsRevision: string;
}

export interface MossNanoFileStatus {
  path: string;
  size: number;
  have: number;
  ready: boolean;
}

export interface MossNanoStatus {
  packVersion: string;
  source: MossNanoSource;
  configured: boolean;
  root: string;
  installedRevision: string | null;
  latestRevision: string;
  updateAvailable: boolean;
  updateBytes: number;
  running: boolean;
  current: string | null;
  error: string | null;
  ready: boolean;
  haveBytes: number;
  totalBytes: number;
  files: MossNanoFileStatus[];
}

export interface TtsEngineEntry {
  id: TtsEngineId;
  label: string;
  supported: boolean;
  configured: boolean;
  ready: boolean;
  downloading: boolean;
  haveBytes: number;
  totalBytes: number;
  error: string | null;
}

export interface TtsEnginesStatus {
  active: TtsEngineId;
  selected: TtsEngineId | null;
  latestReady: boolean;
  usingLegacy: boolean;
  updateAvailable: boolean;
  updateBytes: number;
  listenReady: boolean;
  listenHaveBytes: number;
  listenTotalBytes: number;
  engines: TtsEngineEntry[];
  mossNano: MossNanoStatus;
  kokoro: KokoroStatus;
}

export interface MossNanoBenchArgs {
  texts: string[];
  threads?: number[];
  speed?: number;
  reps?: number;
  useCoreml?: boolean;
}

export interface TtsEngineBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

export function ttsEngineStatus(bridge: TtsEngineBridge): Promise<TtsEnginesStatus> {
  return bridge.invoke<TtsEnginesStatus>(TTS_ENGINE_COMMANDS.status);
}

export function checkTtsEngineUpdate(bridge: TtsEngineBridge): Promise<TtsEnginesStatus> {
  return bridge.invoke<TtsEnginesStatus>(TTS_ENGINE_COMMANDS.checkUpdate);
}

export function selectTtsEngine(
  bridge: TtsEngineBridge,
  engine: TtsEngineId,
): Promise<TtsEnginesStatus> {
  return bridge.invoke<TtsEnginesStatus>(TTS_ENGINE_COMMANDS.select, { engine });
}

export function startTtsEngineDownload(
  bridge: TtsEngineBridge,
  params: {
    engine: TtsEngineId;
    source?: MossNanoSource;
    variants?: KokoroVariant[];
  },
): Promise<TtsEnginesStatus> {
  return bridge.invoke<TtsEnginesStatus>(TTS_ENGINE_COMMANDS.download, params);
}

// Debug builds with `moss-nano` feature only.
export function runMossNanoBench(
  bridge: TtsEngineBridge,
  args: MossNanoBenchArgs,
): Promise<unknown> {
  return bridge.invoke(TTS_ENGINE_COMMANDS.benchMossNano, { args });
}

export type EngineDownloadState =
  | { kind: "unsupported" }
  | { kind: "unconfigured" }
  | { kind: "ready" }
  | { kind: "downloading"; fraction: number; current: string | null }
  | { kind: "failed"; error: string; fraction: number }
  | { kind: "idle"; fraction: number };

export function engineDownloadState(
  status: TtsEnginesStatus,
  id: TtsEngineId,
): EngineDownloadState {
  const entry = status.engines.find((e) => e.id === id);
  if (!entry || !entry.supported) return { kind: "unsupported" };
  if (entry.ready) return { kind: "ready" };
  const fraction =
    entry.totalBytes > 0 ? Math.min(1, entry.haveBytes / entry.totalBytes) : 0;
  if (entry.downloading) {
    const current = id === "moss-nano" ? status.mossNano.current : status.kokoro.current;
    return { kind: "downloading", fraction, current };
  }
  if (entry.error) return { kind: "failed", error: entry.error, fraction };
  if (!entry.configured) return { kind: "unconfigured" };
  return { kind: "idle", fraction };
}
