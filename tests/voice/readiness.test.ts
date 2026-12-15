import { expect, test } from "bun:test";
import { TTS_ENGINE_COMMANDS, type TtsEngineBridge, type TtsEnginesStatus } from "../../src/voice/tts-engine";
import { createVoiceReadiness } from "../../src/voice/readiness";

function makeStatus(overrides: {
  latestReady?: boolean;
  usingLegacy?: boolean;
  listenReady?: boolean;
  running?: boolean;
  haveBytes?: number;
  totalBytes?: number;
  listenHaveBytes?: number;
  listenTotalBytes?: number;
  current?: string | null;
  error?: string | null;
  kokoroRunning?: boolean;
  kokoroError?: string | null;
} = {}): TtsEnginesStatus {
  return {
    active: "moss-nano",
    selected: "moss-nano",
    latestReady: overrides.latestReady ?? false,
    usingLegacy: overrides.usingLegacy ?? false,
    updateAvailable: false,
    updateBytes: 0,
    listenReady: overrides.listenReady ?? false,
    listenHaveBytes: overrides.listenHaveBytes ?? 0,
    listenTotalBytes: overrides.listenTotalBytes ?? 700_000_000,
    engines: [],
    mossNano: {
      packVersion: "v1",
      source: { hfHost: "https://huggingface.co", ttsRepo: "repo", ttsRevision: "main" },
      configured: true,
      root: "/tmp/moss",
      installedRevision: overrides.latestReady ? "main" : null,
      latestRevision: "main",
      updateAvailable: false,
      updateBytes: 0,
      running: overrides.running ?? false,
      current: overrides.current ?? null,
      error: overrides.error ?? null,
      ready: overrides.latestReady ?? false,
      haveBytes: overrides.haveBytes ?? 0,
      totalBytes: overrides.totalBytes ?? 360_000_000,
      files: [],
    },
    kokoro: {
      repo: "repo",
      revision: "main",
      root: "/tmp/kokoro",
      running: overrides.kokoroRunning ?? false,
      current: null,
      error: overrides.kokoroError ?? null,
      ready: [],
      requested: [],
      haveBytes: 0,
      totalBytes: 0,
      files: [],
    },
  };
}

function fakeClock() {
  let nextId = 1;
  const tasks = new Map<number, () => void>();
  return {
    clock: {
      setTimeout(fn: () => void) {
        const id = nextId++;
        tasks.set(id, fn);
        return id;
      },
      clearTimeout(handle: unknown) {
        tasks.delete(handle as number);
      },
    },
    async tick() {
      const pending = [...tasks.entries()];
      tasks.clear();
      for (const [, fn] of pending) fn();
      await Promise.resolve();
      await Promise.resolve();
    },
    pendingCount() {
      return tasks.size;
    },
  };
}

test("non-native hosts pass through immediately without invoking status", async () => {
  let calls = 0;
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => false,
    bridge: {
      async invoke<T>() {
        calls += 1;
        return {} as T;
      },
    },
  });

  expect(await controller.checkReady()).toBe(true);
  expect(await controller.ensureReady({ source: "audiobook" })).toBe(true);
  expect(calls).toBe(0);
  expect(controller.getSnapshot().phase).toBe("idle");
});

test("native ready status passes through and Android requires listenReady", async () => {
  let current = makeStatus({ latestReady: true, listenReady: false });
  const bridge: TtsEngineBridge = {
    async invoke<T>() {
      return current as T;
    },
  };

  const ios = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    bridge,
  });
  expect(await ios.ensureReady({ source: "call" })).toBe(true);
  expect(ios.getSnapshot().phase).toBe("idle");

  const android = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "android",
    bridge,
  });
  expect(await android.ensureReady({ source: "call" })).toBe(false);
  expect(android.getSnapshot()).toMatchObject({
    phase: "prompt",
    source: "call",
    dialogOpen: true,
    includesListening: true,
  });

  current = makeStatus({ latestReady: true, listenReady: true });
  expect(await android.ensureReady({ source: "call" })).toBe(true);
  expect(android.getSnapshot().phase).toBe("idle");
});

test("prompt -> startDownload -> poll -> auto-continues pending action when dialog stays open", async () => {
  const queue: TtsEnginesStatus[] = [
    makeStatus({ haveBytes: 180_000_000, totalBytes: 360_000_000 }),
    makeStatus({ running: true, haveBytes: 270_000_000, totalBytes: 360_000_000 }),
    makeStatus({ latestReady: true, haveBytes: 360_000_000, totalBytes: 360_000_000 }),
  ];
  const invokes: string[] = [];
  const fc = fakeClock();
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    clock: fc.clock,
    bridge: {
      async invoke<T>(command: string) {
        invokes.push(command);
        return (queue.shift() ?? makeStatus({ latestReady: true })) as T;
      },
    },
  });

  let resumed = 0;
  const ok = await controller.ensureReady({
    source: "audiobook",
    onReady: () => {
      resumed += 1;
    },
  });
  expect(ok).toBe(false);
  expect(controller.getSnapshot()).toMatchObject({
    phase: "prompt",
    resumable: true,
    percent: 50,
    dialogOpen: true,
    minimized: false,
  });

  await controller.startDownload();
  expect(invokes).toEqual([TTS_ENGINE_COMMANDS.status, TTS_ENGINE_COMMANDS.download]);
  expect(controller.getSnapshot()).toMatchObject({
    phase: "downloading",
    percent: 75,
    dialogOpen: true,
    minimized: false,
  });

  await fc.tick();
  expect(resumed).toBe(1);
  expect(controller.getSnapshot().phase).toBe("idle");
  expect(controller.getSnapshot().dialogOpen).toBe(false);
  expect(fc.pendingCount()).toBe(0);
});

test("minimize keeps polling in background and surfaces ready pill instead of interrupting user", async () => {
  const queue: TtsEnginesStatus[] = [
    makeStatus({ haveBytes: 0, totalBytes: 360_000_000 }),
    makeStatus({ running: true, haveBytes: 90_000_000, totalBytes: 360_000_000 }),
    makeStatus({ running: true, haveBytes: 180_000_000, totalBytes: 360_000_000 }),
    makeStatus({ latestReady: true, haveBytes: 360_000_000, totalBytes: 360_000_000 }),
  ];
  const fc = fakeClock();
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    clock: fc.clock,
    bridge: {
      async invoke<T>() {
        return (queue.shift() ?? makeStatus({ latestReady: true })) as T;
      },
    },
  });

  let continued = 0;
  await controller.ensureReady({
    source: "call",
    onReady: () => {
      continued += 1;
    },
  });
  await controller.startDownload();
  controller.minimize();
  expect(controller.getSnapshot()).toMatchObject({
    phase: "downloading",
    dialogOpen: false,
    minimized: true,
    percent: 25,
  });

  await fc.tick();
  expect(controller.getSnapshot()).toMatchObject({
    phase: "downloading",
    minimized: true,
    percent: 50,
  });

  await fc.tick();
  expect(continued).toBe(0);
  expect(controller.getSnapshot()).toMatchObject({
    phase: "ready",
    percent: 100,
    dialogOpen: false,
    minimized: true,
    hasPendingAction: true,
  });

  controller.continuePending();
  expect(continued).toBe(1);
  expect(controller.getSnapshot().phase).toBe("idle");
});

test("re-entry while already downloading opens progress dialog without double-starting", async () => {
  let startCount = 0;
  const fc = fakeClock();
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    clock: fc.clock,
    bridge: {
      async invoke<T>(command: string) {
        if (command === TTS_ENGINE_COMMANDS.download) startCount += 1;
        return makeStatus({ running: true, haveBytes: 120_000_000, totalBytes: 360_000_000 }) as T;
      },
    },
  });

  await controller.ensureReady({ source: "audiobook" });
  expect(controller.getSnapshot()).toMatchObject({
    phase: "downloading",
    dialogOpen: true,
    percent: 33,
  });

  controller.cancelPrompt();
  expect(controller.getSnapshot()).toMatchObject({
    phase: "downloading",
    dialogOpen: false,
    minimized: true,
  });

  await controller.startDownload();
  expect(startCount).toBe(0);
});

test("download error surfaces failed state and retry recovers cleanly", async () => {
  let failDownload = true;
  const fc = fakeClock();
  const controller = createVoiceReadiness({
    hasNativeSpeech: () => true,
    platform: () => "ios",
    clock: fc.clock,
    bridge: {
      async invoke<T>(command: string) {
        if (command === TTS_ENGINE_COMMANDS.download && failDownload) {
          throw new Error("Network timeout");
        }
        if (command === TTS_ENGINE_COMMANDS.download) {
          return makeStatus({ latestReady: true, haveBytes: 360_000_000, totalBytes: 360_000_000 }) as T;
        }
        return makeStatus({ haveBytes: 90_000_000, totalBytes: 360_000_000 }) as T;
      },
    },
  });

  let resumed = 0;
  await controller.ensureReady({
    source: "call",
    onReady: () => {
      resumed += 1;
    },
  });
  await controller.startDownload();
  expect(controller.getSnapshot()).toMatchObject({
    phase: "failed",
    error: "Network timeout",
    dialogOpen: true,
  });

  failDownload = false;
  await controller.startDownload();
  expect(resumed).toBe(1);
  expect(controller.getSnapshot().phase).toBe("idle");
});
