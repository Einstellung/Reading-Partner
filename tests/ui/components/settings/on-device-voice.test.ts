import { describe, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TTS_ENGINE_COMMANDS,
  type TtsEngineBridge,
  type TtsEnginesStatus,
} from "../../../../src/ai/voice/tts-engine";
import {
  ANDROID_FALLBACK_TOTAL_BYTES,
  ANDROID_LISTEN_TOTAL_BYTES,
  FALLBACK_TOTAL_BYTES,
  POLL_MS,
  createVoicePoller,
  fallbackTotalBytes,
  isCallVoice,
  megabytes,
  percentOf,
  voiceBytes,
  voiceReady,
  voiceRowView,
  type Clock,
} from "../../../../src/ui/components/settings/on-device-voice";

const ROOT = join(import.meta.dir, "../../../..");
const MOSS_TOTAL = 362_420_402;
const LISTEN_TOTAL = 484_216_288 + 214_392_480 + 2_327_524 + 8_679_182;

function status(over: Partial<TtsEnginesStatus> = {}): TtsEnginesStatus {
  const mossOver = over.mossNano;
  return {
    active: "moss-nano",
    selected: null,
    latestReady: false,
    usingLegacy: false,
    updateAvailable: false,
    updateBytes: 0,
    listenReady: true,
    listenHaveBytes: 0,
    listenTotalBytes: 0,
    engines: [
      {
        id: "moss-nano",
        label: "MOSS-TTS-Nano (Serena · 0.90x)",
        supported: true,
        configured: true,
        ready: over.latestReady ?? false,
        downloading: false,
        haveBytes: 0,
        totalBytes: MOSS_TOTAL,
        error: null,
      },
    ],
    kokoro: {
      repo: "hexgrad/Kokoro-82M-v1.1-zh",
      revision: "rev",
      root: "/tmp/kokoro",
      running: false,
      current: null,
      error: null,
      ready: [],
      requested: [],
      haveBytes: 0,
      totalBytes: 0,
      files: [],
    },
    ...over,
    mossNano: {
      packVersion: "ep2-q4q8-v1",
      source: {
        hfHost: "https://huggingface.co",
        ttsRepo: "xinyuan-h/lumen-moss-nano-serena",
        ttsRevision: "d033e313890848c6787daee2b3816a567db30761",
      },
      configured: true,
      root: "/tmp/moss-nano",
      installedRevision: null,
      latestRevision: "d033e313890848c6787daee2b3816a567db30761",
      updateAvailable: false,
      updateBytes: 0,
      running: false,
      current: null,
      error: null,
      ready: over.latestReady ?? false,
      haveBytes: 0,
      totalBytes: MOSS_TOTAL,
      files: [],
      ...mossOver,
    },
  };
}

describe("voiceBytes and formatting", () => {
  test("uses manifest fallback totals for iOS and Android", () => {
    expect(FALLBACK_TOTAL_BYTES).toBe(MOSS_TOTAL);
    expect(ANDROID_LISTEN_TOTAL_BYTES).toBe(LISTEN_TOTAL);
    expect(ANDROID_FALLBACK_TOTAL_BYTES).toBe(MOSS_TOTAL + LISTEN_TOTAL);
    expect(fallbackTotalBytes("ios")).toBe(MOSS_TOTAL);
    expect(fallbackTotalBytes("android")).toBe(MOSS_TOTAL + LISTEN_TOTAL);
    expect(isCallVoice("ios")).toBe(false);
    expect(isCallVoice("android")).toBe(true);
  });

  test("counts MOSS-Nano bytes on iOS and adds listen bytes on Android", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    expect(voiceBytes(status({ mossNano: { ...status().mossNano, haveBytes: 180_000_000 } }))).toEqual({
      have: 180_000_000,
      total: MOSS_TOTAL,
    });

    spyOn(os, "platform").mockImplementation((() => "android") as typeof os.platform);
    expect(
      voiceBytes(
        status({
          mossNano: { ...status().mossNano, haveBytes: MOSS_TOTAL },
          listenHaveBytes: 100_000_000,
          listenTotalBytes: LISTEN_TOTAL,
        }),
      ),
    ).toEqual({
      have: MOSS_TOTAL + 100_000_000,
      total: MOSS_TOTAL + LISTEN_TOTAL,
    });
  });

  test("megabytes and percentOf format deterministically", () => {
    expect(megabytes(FALLBACK_TOTAL_BYTES)).toBe(362);
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(3, 3)).toBe(99);
    expect(percentOf(5, 0)).toBe(0);
  });
});

describe("voiceRowView", () => {
  test("no status reads as idle at the manifest size", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    expect(voiceRowView(null)).toEqual({ kind: "idle", totalMB: 362, resumable: false, percent: 0 });
  });

  test("idle with partial bytes on disk is resumable", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    const s = status({ mossNano: { ...status().mossNano, haveBytes: 181_210_201 } });
    expect(voiceRowView(s)).toEqual({ kind: "idle", totalMB: 362, resumable: true, percent: 50 });
  });

  test("running shows downloading progress and tracks replacement flag", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    const s = status({
      usingLegacy: true,
      mossNano: { ...status().mossNano, running: true, haveBytes: 181_210_201 },
    });
    expect(voiceRowView(s)).toEqual({
      kind: "downloading",
      percent: 50,
      haveMB: 181,
      totalMB: 362,
      replacing: true,
    });
  });

  test("legacy Kokoro or outdated MOSS-Nano shows update-available with Replace button", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    const legacy = status({
      active: "kokoro",
      latestReady: false,
      usingLegacy: true,
      updateAvailable: true,
      updateBytes: MOSS_TOTAL,
    });
    expect(voiceReady(legacy)).toBe(true);
    expect(voiceRowView(legacy)).toEqual({
      kind: "update-available",
      updateMB: 362,
      totalMB: 362,
      legacy: true,
    });

    const olderMoss = status({
      active: "moss-nano",
      latestReady: true,
      usingLegacy: false,
      updateAvailable: true,
      updateBytes: 154_159_104,
      mossNano: { ...status().mossNano, ready: true, updateAvailable: true, updateBytes: 154_159_104 },
    });
    expect(voiceRowView(olderMoss)).toEqual({
      kind: "update-available",
      updateMB: 154,
      totalMB: 362,
      legacy: false,
    });
  });

  test("up-to-date MOSS-Nano shows ready (requiring listenReady on Android)", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    expect(voiceRowView(status({ latestReady: true }))).toEqual({ kind: "ready" });

    spyOn(os, "platform").mockImplementation((() => "android") as typeof os.platform);
    expect(
      voiceRowView(
        status({
          latestReady: true,
          listenReady: false,
          listenTotalBytes: LISTEN_TOTAL,
          mossNano: { ...status().mossNano, haveBytes: MOSS_TOTAL },
        }),
      ).kind,
    ).toBe("idle");
    expect(
      voiceRowView(
        status({
          latestReady: true,
          listenReady: true,
          listenHaveBytes: LISTEN_TOTAL,
          listenTotalBytes: LISTEN_TOTAL,
        }),
      ),
    ).toEqual({ kind: "ready" });
  });

  test("errors surface as failed while starting waits for running", () => {
    spyOn(os, "platform").mockImplementation((() => "ios") as typeof os.platform);
    expect(voiceRowView(null, { startError: "denied" })).toMatchObject({ kind: "failed", error: "denied" });
    expect(voiceRowView(status(), { starting: true }).kind).toBe("starting");
  });
});

function manualClock() {
  let pending: Array<{ fn: () => void; ms: number; id: number }> = [];
  let next = 1;
  const clock: Clock = {
    setTimeout(fn, ms) {
      const id = next++;
      pending.push({ fn, ms, id });
      return id;
    },
    clearTimeout(id) {
      pending = pending.filter((p) => p.id !== id);
    },
  };
  return {
    clock,
    pending: () => pending.map((p) => p.ms),
    tick() {
      const due = pending;
      pending = [];
      for (const p of due) p.fn();
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function scripted(statuses: Array<TtsEnginesStatus | Error>) {
  const calls: Array<[string, Record<string, unknown> | undefined]> = [];
  const bridge: TtsEngineBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      const s = statuses.shift() ?? status();
      if (s instanceof Error) throw s;
      return s as T;
    },
  };
  return { bridge, calls };
}

describe("createVoicePoller", () => {
  test("reads status once and checks HF update quietly when idle", async () => {
    const s0 = status({ latestReady: true });
    const s1 = status({ latestReady: true, updateAvailable: true, updateBytes: 154_000_000 });
    const { bridge, calls } = scripted([s0, s1]);
    const c = manualClock();
    const seen: TtsEnginesStatus[] = [];
    createVoicePoller(bridge, (s) => seen.push(s), () => {}, c.clock).kick();
    await flush();
    await flush();
    expect(calls.map((x) => x[0])).toEqual([
      TTS_ENGINE_COMMANDS.status,
      TTS_ENGINE_COMMANDS.checkUpdate,
    ]);
    expect(seen.map((s) => s.updateAvailable)).toEqual([false, true]);
    expect(c.pending()).toEqual([]);
  });

  test("polls every second while downloading and stops once finished", async () => {
    const running = status({ mossNano: { ...status().mossNano, running: true } });
    const done = status({ latestReady: true });
    const { bridge, calls } = scripted([running, running, done]);
    const c = manualClock();
    createVoicePoller(bridge, () => {}, () => {}, c.clock).kick();
    await flush();
    expect(c.pending()).toEqual([POLL_MS]);
    c.tick();
    await flush();
    c.tick();
    await flush();
    expect(calls.map((x) => x[0])).toEqual([
      TTS_ENGINE_COMMANDS.status,
      TTS_ENGINE_COMMANDS.status,
      TTS_ENGINE_COMMANDS.status,
      TTS_ENGINE_COMMANDS.checkUpdate,
    ]);
    expect(c.pending()).toEqual([]);
  });

  test("start invokes tts_engine_download for moss-nano and polls", async () => {
    const running = status({ mossNano: { ...status().mossNano, running: true } });
    const { bridge, calls } = scripted([running, running]);
    const c = manualClock();
    await createVoicePoller(bridge, () => {}, () => {}, c.clock).start();
    await flush();
    expect(calls[0]).toEqual([TTS_ENGINE_COMMANDS.download, { engine: "moss-nano" }]);
    expect(calls[1][0]).toBe(TTS_ENGINE_COMMANDS.status);
    expect(c.pending()).toEqual([POLL_MS]);
  });

  test("refused start passes error string to onError", async () => {
    const bridge: TtsEngineBridge = {
      invoke: async () => {
        throw "Command tts_engine_download not allowed";
      },
    };
    const errors: string[] = [];
    await createVoicePoller(bridge, () => {}, (e) => errors.push(e), manualClock().clock).start();
    expect(errors).toEqual(["Command tts_engine_download not allowed"]);
  });
});

describe("strings", () => {
  test("every locale has the on-device voice keys with the same placeholders", () => {
    const keys = [
      "onDeviceVoice",
      "onDeviceVoiceHint",
      "onDeviceVoiceSize",
      "onDeviceVoiceDownload",
      "onDeviceVoiceResume",
      "onDeviceVoiceStarting",
      "onDeviceVoiceProgress",
      "onDeviceVoiceFailed",
      "onDeviceVoiceRetry",
      "onDeviceVoiceReady",
      "onDeviceVoiceReplace",
      "onDeviceVoiceUpdateHint",
      "voiceCall",
      "onDeviceVoiceCallHint",
      "onDeviceVoiceCallSize",
    ];
    const en = readFileSync(join(ROOT, "src/i18n/messages/settings/en.ts"), "utf8");
    const holes = (src: string, key: string) => {
      const m = src.match(new RegExp(`"optional\\.${key}": "([^"]*)"`));
      expect(m).not.toBeNull();
      return (m![1].match(/\{\w+\}/g) ?? []).sort();
    };
    for (const loc of ["zh-CN", "ja", "ko", "es", "fr", "de", "pt", "ru"]) {
      const src = readFileSync(join(ROOT, `src/i18n/messages/settings/${loc}.ts`), "utf8");
      for (const k of keys) expect(holes(src, k)).toEqual(holes(en, k));
    }
  });
});
