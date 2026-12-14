import { expect, test } from "bun:test";
import {
  SPEECH_EVENT,
  createNativeSpeakSentence,
  prepareTextForSpeech,
  type NativeSpeechEvent,
  type NativeTtsBridge,
} from "../../../src/reading/audiobook/native-tts";
import {
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PUSH,
  SPEAK_STOP,
  VOICE_PLUGIN,
} from "../../../src/soul/voice/conversation";

function fakeBridge(options: {
  onBegin?: (args?: Record<string, unknown>) => Promise<number>;
  onPush?: (args?: Record<string, unknown>) => Promise<void>;
  onClose?: () => Promise<void>;
  onStop?: () => Promise<void>;
} = {}) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Set<(event: NativeSpeechEvent) => void>();
  let subscriptions = 0;
  let unregisters = 0;

  const bridge: NativeTtsBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      switch (command) {
        case SPEAK_BEGIN:
          return (options.onBegin ? await options.onBegin(args) : 1) as T;
        case SPEAK_PUSH:
          await options.onPush?.(args);
          return undefined as T;
        case SPEAK_CLOSE:
          await options.onClose?.();
          return undefined as T;
        case SPEAK_STOP:
          await options.onStop?.();
          return { utterance: 1, sentence: 0, positionMs: 0, durationMs: 0 } as T;
        default:
          throw new Error(`Unexpected command: ${command}`);
      }
    },
    async subscribe(plugin, event, cb) {
      expect(plugin).toBe(VOICE_PLUGIN);
      expect(event).toBe(SPEECH_EVENT);
      subscriptions += 1;
      listeners.add(cb);
      return {
        async unregister() {
          unregisters += 1;
          listeners.delete(cb);
        },
      };
    },
  };

  const emit = (event: NativeSpeechEvent) => {
    for (const cb of [...listeners]) cb(event);
  };

  return {
    bridge,
    calls,
    emit,
    stats: () => ({
      activeListeners: listeners.size,
      subscriptions,
      unregisters,
    }),
  };
}

test("prepareTextForSpeech strips citations and markdown, normalizes Chinese, and keeps English ASCII", () => {
  expect(prepareTextForSpeech("这是**2026年**的 12% 增长 [p.42]。")).toBe(
    "这是二〇二六年的百分之十二增长。",
  );
  expect(
    prepareTextForSpeech(
      "Look at **Chapter 3** with 12% growth in 2026 [pp. 12-14].",
    ),
  ).toBe("Look at Chapter 3 with 12% growth in 2026.");
  expect(prepareTextForSpeech("  [p.18]  [pp. 2-3] ")).toBe("");
});

test("speaks a sentence with rate, resolves on speaking end, and unregisters listener", async () => {
  const fake = fakeBridge({
    onClose: async () => {
      queueMicrotask(() => {
        fake.emit({ kind: "speaking", value: 1 });
        fake.emit({ kind: "speaking", value: 0, reason: "done" });
      });
    },
  });
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });

  await speak("核心论点在这里 [p.12]。", 1.2, new AbortController().signal);

  expect(fake.calls).toEqual([
    { command: SPEAK_BEGIN, args: { rate: 1.2 } },
    { command: SPEAK_PUSH, args: { text: "核心论点在这里。" } },
    { command: SPEAK_CLOSE, args: undefined },
  ]);
  expect(fake.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 1,
    unregisters: 1,
  });
});

test("ignores stale speaking:0 interrupted events before speaking:1", async () => {
  const fake = fakeBridge({
    onBegin: async () => {
      fake.emit({ kind: "speaking", value: 0, reason: "interrupted" });
      return 2;
    },
    onClose: async () => {
      queueMicrotask(() => {
        fake.emit({ kind: "speaking", value: 1 });
        fake.emit({ kind: "speaking", value: 0, reason: "done" });
      });
    },
  });
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });

  await speak("第二句开始。", 1, new AbortController().signal);
  expect(fake.stats().activeListeners).toBe(0);
});

test("aborts active speech with speak_stop and unregisters listener", async () => {
  const fake = fakeBridge({
    onClose: async () => {
      fake.emit({ kind: "speaking", value: 1 });
    },
  });
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });
  const controller = new AbortController();

  const speaking = speak("正在讲这句话。", 1.5, controller.signal);
  await new Promise((r) => setTimeout(r, 10));
  controller.abort();

  await expect(speaking).rejects.toHaveProperty("name", "AbortError");
  expect(fake.calls.map((c) => c.command)).toEqual([
    SPEAK_BEGIN,
    SPEAK_PUSH,
    SPEAK_CLOSE,
    SPEAK_STOP,
  ]);
  expect(fake.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 1,
    unregisters: 1,
  });
});

test("aborting while speak_begin is pending calls speak_stop once speak_begin settles", async () => {
  let resolveBegin!: (utterance: number) => void;
  const fake = fakeBridge({
    onBegin: () =>
      new Promise<number>((resolve) => {
        resolveBegin = resolve;
      }),
  });
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });
  const controller = new AbortController();

  const speaking = speak("等待开讲。", 1, controller.signal);
  await new Promise((r) => setTimeout(r, 10));
  controller.abort();

  await expect(speaking).rejects.toHaveProperty("name", "AbortError");
  expect(fake.calls.map((c) => c.command)).toEqual([SPEAK_BEGIN]);

  resolveBegin(7);
  await new Promise((r) => setTimeout(r, 10));

  expect(fake.calls.map((c) => c.command)).toEqual([SPEAK_BEGIN, SPEAK_STOP]);
  expect(fake.stats().activeListeners).toBe(0);
});

test("surfaces speak_begin rejection such as missing on-device voice", async () => {
  const notDownloaded =
    "MOSS-Nano voice is not downloaded yet. Open Settings to configure and download it.";
  const fake = fakeBridge({
    onBegin: async () => {
      throw new Error(notDownloaded);
    },
  });
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });

  await expect(
    speak("测试句子。", 1, new AbortController().signal),
  ).rejects.toThrow(notDownloaded);
  expect(fake.calls.map((c) => c.command)).toEqual([SPEAK_BEGIN]);
  expect(fake.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 1,
    unregisters: 1,
  });
});

test("rejects on native synthesis failure before and after speaking:1", async () => {
  const beforeStart = fakeBridge({
    onClose: async () => {
      queueMicrotask(() => {
        beforeStart.emit({ kind: "speaking", value: 0, reason: "failed" });
      });
    },
  });
  const speakBefore = createNativeSpeakSentence({ bridge: beforeStart.bridge });
  await expect(
    speakBefore("失败于启动前。", 1, new AbortController().signal),
  ).rejects.toThrow("On-device speech synthesis failed.");
  expect(beforeStart.stats().activeListeners).toBe(0);

  const midStream = fakeBridge({
    onClose: async () => {
      queueMicrotask(() => {
        midStream.emit({ kind: "speaking", value: 1 });
        midStream.emit({ kind: "speaking", value: 0, reason: "lost" });
      });
    },
  });
  const speakMid = createNativeSpeakSentence({ bridge: midStream.bridge });
  await expect(
    speakMid("播放中途音频丢失。", 1, new AbortController().signal),
  ).rejects.toThrow("On-device speech stopped (lost).");
  expect(midStream.stats().activeListeners).toBe(0);
});

test("times out if playback never starts and calls speak_stop", async () => {
  const fake = fakeBridge();
  const speak = createNativeSpeakSentence({
    bridge: fake.bridge,
    startupTimeoutMs: 20,
  });

  await expect(
    speak("永远不开始。", 1, new AbortController().signal),
  ).rejects.toThrow("On-device speech did not start in time.");
  expect(fake.calls.map((c) => c.command)).toEqual([
    SPEAK_BEGIN,
    SPEAK_PUSH,
    SPEAK_CLOSE,
    SPEAK_STOP,
  ]);
  expect(fake.stats().activeListeners).toBe(0);
});

test("skips empty or citation-only sentences without calling speak_begin", async () => {
  const fake = fakeBridge();
  const speak = createNativeSpeakSentence({ bridge: fake.bridge });

  await speak("  [p.42] ", 1, new AbortController().signal);
  expect(fake.calls).toEqual([]);
  expect(fake.stats().subscriptions).toBe(0);
});
