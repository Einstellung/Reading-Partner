import { expect, test } from "bun:test";
import {
  SPEAK_PUSH_BATCH,
  SPEECH_EVENT,
  createNativeSpeakSentence,
  createNativeSpeechStream,
  createSentenceSpeechStream,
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
} from "../../../src/voice/conversation";

import { PLAYHEAD_EVENT } from "../../../src/voice/long-speech";

function fakeBridge(options: {
  onBegin?: (args?: Record<string, unknown>) => Promise<number>;
  onPush?: (args?: Record<string, unknown>) => Promise<void>;
  onClose?: () => Promise<void>;
  onStop?: () => Promise<void>;
  failPlayheadSubscribe?: boolean;
} = {}) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const speechListeners = new Set<(event: NativeSpeechEvent) => void>();
  const playheadListeners = new Set<(event: NativeSpeechEvent) => void>();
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
        case SPEAK_PUSH_BATCH:
          await options.onPush?.(args);
          return ((args?.texts as string[] | undefined)?.length ?? 0) as T;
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
      if (event === PLAYHEAD_EVENT) {
        if (options.failPlayheadSubscribe) {
          throw new Error("playhead unavailable");
        }
        subscriptions += 1;
        playheadListeners.add(cb);
        return {
          async unregister() {
            unregisters += 1;
            playheadListeners.delete(cb);
          },
        };
      }
      expect(event).toBe(SPEECH_EVENT);
      subscriptions += 1;
      speechListeners.add(cb);
      return {
        async unregister() {
          unregisters += 1;
          speechListeners.delete(cb);
        },
      };
    },
  };

  const emit = (event: NativeSpeechEvent) => {
    for (const cb of [...speechListeners]) cb(event);
  };

  const emitPlayhead = (event: NativeSpeechEvent & { index?: number }) => {
    for (const cb of [...playheadListeners]) cb(event);
  };

  return {
    bridge,
    calls,
    emit,
    emitPlayhead,
    stats: () => ({
      activeListeners: speechListeners.size + playheadListeners.size,
      subscriptions,
      unregisters,
    }),
  };
}

test("prepareTextForSpeech strips citations and markdown, normalizes Chinese, and keeps English ASCII", () => {
  expect(prepareTextForSpeech("这是**2026年**的 12% 增长 [p.42]。")).toBe(
    "这是二零二六年的百分之十二增长。",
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

test("createNativeSpeechStream streams multiple sentences, preserves Latin, and closes cleanly", async () => {
  const fake = fakeBridge({
    onBegin: async () => 5,
    onClose: async () => {
      queueMicrotask(() => {
        fake.emit({ kind: "speaking", value: 1 });
        fake.emit({ kind: "speaking", value: 0, reason: "done" });
      });
    },
  });
  const stream = createNativeSpeechStream({ bridge: fake.bridge, rate: 1.2 });

  stream.push("First point in **2026** has 12% growth. ");
  stream.push("Second point cites [p.14].");
  await stream.finish();

  expect(fake.calls).toEqual([
    { command: SPEAK_BEGIN, args: { rate: 1.2 } },
    { command: SPEAK_PUSH_BATCH, args: { texts: ["First point in 2026 has 12% growth."], utterance: 5 } },
    { command: SPEAK_PUSH_BATCH, args: { texts: ["Second point cites."], utterance: 5 } },
    { command: SPEAK_CLOSE, args: { utterance: 5 } },
  ]);
  expect(fake.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 2,
    unregisters: 2,
  });
});

test("createNativeSpeechStream skips empty streams and resolves cleanly on native barge-in interruption", async () => {
  const empty = fakeBridge();
  await createNativeSpeechStream({ bridge: empty.bridge }).finish();
  expect(empty.calls).toEqual([]);
  expect(empty.stats().subscriptions).toBe(0);

  const interrupted = fakeBridge({
    onBegin: async () => 9,
    onClose: async () => {
      queueMicrotask(() => {
        interrupted.emit({ kind: "speaking", value: 1 });
        interrupted.emit({ kind: "speaking", value: 0, reason: "interrupted" });
      });
    },
  });
  const stream = createNativeSpeechStream({ bridge: interrupted.bridge });
  stream.push("这是回答的第一句话。");
  await stream.finish();
  expect(interrupted.stats().activeListeners).toBe(0);
});

test("createNativeSpeechStream aborts mid-stream and while speak_begin is pending", async () => {
  const mid = fakeBridge({
    onBegin: async () => 11,
    onClose: async () => {
      mid.emit({ kind: "speaking", value: 1 });
    },
  });
  const midStream = createNativeSpeechStream({ bridge: mid.bridge });
  midStream.push("先说这一句，");
  const finishing = midStream.finish();
  await new Promise((r) => setTimeout(r, 10));
  midStream.abort();
  await expect(finishing).rejects.toHaveProperty("name", "AbortError");
  expect(mid.calls.map((c) => c.command)).toEqual([
    SPEAK_BEGIN,
    SPEAK_PUSH_BATCH,
    SPEAK_CLOSE,
    SPEAK_STOP,
  ]);
  expect(mid.calls[3]?.args).toEqual({ utterance: 11 });
  expect(mid.stats().activeListeners).toBe(0);

  let resolveBegin!: (utterance: number) => void;
  const pending = fakeBridge({
    onBegin: () =>
      new Promise<number>((resolve) => {
        resolveBegin = resolve;
      }),
  });
  const pendingStream = createNativeSpeechStream({ bridge: pending.bridge });
  pendingStream.push("等待开启的一句话。");
  const pendingDone = pendingStream.finish();
  await new Promise((r) => setTimeout(r, 10));
  pendingStream.abort();
  await expect(pendingDone).rejects.toHaveProperty("name", "AbortError");
  resolveBegin(13);
  await new Promise((r) => setTimeout(r, 10));
  expect(pending.calls.map((c) => c.command)).toEqual([SPEAK_BEGIN, SPEAK_STOP]);
  expect(pending.calls[1]?.args).toEqual({ utterance: 13 });
  expect(pending.stats().activeListeners).toBe(0);
});

test("createSentenceSpeechStream speaks sequentially and abort cancels remaining sentences", async () => {
  const spoken: string[] = [];
  const stream = createSentenceSpeechStream(
    async (text, rate, signal) => {
      expect(rate).toBe(1.5);
      if (signal.aborted) {
        const err = new Error("aborted");
        err.name = "AbortError";
        throw err;
      }
      spoken.push(text);
    },
    { rate: 1.5 },
  );
  stream.push("First line with 2026 data. ");
  stream.push("Second line follows.");
  await stream.finish();
  expect(spoken).toEqual(["First line with 2026 data.", "Second line follows."]);

  const seen: string[] = [];
  const abortable = createSentenceSpeechStream(
    (text, _rate, signal) =>
      new Promise<void>((_resolve, reject) => {
        seen.push(text);
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
  abortable.push("第一句正在读。");
  abortable.push("第二句不该读。");
  const done = abortable.finish();
  await new Promise((r) => setTimeout(r, 10));
  abortable.abort();
  await expect(done).rejects.toHaveProperty("name", "AbortError");
  expect(seen).toEqual(["第一句正在读。"]);
});

test("createNativeSpeechStream scopes PLAYHEAD_EVENT ended, ignores stale pre-push speech events, and notifies onSettled early", async () => {
  const settledErrors: Array<Error | undefined> = [];
  const fake = fakeBridge({
    onBegin: async () => {
      // Stale events from a prior turn before any batch is pushed must be ignored.
      fake.emit({ kind: "speaking", value: 1 });
      fake.emit({ kind: "speaking", value: 0, reason: "failed" });
      fake.emitPlayhead({ kind: "ended", utterance: 1, reason: "failed" });
      return 2;
    },
    onPush: async () => {
      queueMicrotask(() => {
        fake.emitPlayhead({ kind: "scheduled", utterance: 2, index: 0 });
        // Wrong utterance and unscoped prior-turn stop after playhead started must be ignored.
        fake.emitPlayhead({ kind: "ended", utterance: 1, reason: "failed" });
        fake.emit({ kind: "speaking", value: 0, reason: "failed" });
      });
    },
  });
  const stream = createNativeSpeechStream({
    bridge: fake.bridge,
    onSettled: (error) => {
      settledErrors.push(error);
    },
  });

  stream.push("这是当前回答。下一句继续补充。");
  await new Promise((r) => setTimeout(r, 10));
  expect(fake.calls.some((c) => c.command === SPEAK_PUSH_BATCH)).toBe(true);
  expect(settledErrors).toEqual([]);

  // Native barge-in emits scoped interrupted before finish() is called.
  fake.emitPlayhead({ kind: "ended", utterance: 2, reason: "interrupted" });
  expect(settledErrors).toEqual([undefined]);
  await stream.finish();
  expect(fake.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 2,
    unregisters: 2,
  });

  // Scoped playhead failure settles promptly even before speaking:1.
  const failed = fakeBridge({
    onBegin: async () => 3,
    onPush: async () => {
      queueMicrotask(() => {
        failed.emitPlayhead({ kind: "ended", utterance: 3, reason: "lost" });
      });
    },
  });
  const failedStream = createNativeSpeechStream({
    bridge: failed.bridge,
    startupTimeoutMs: 5_000,
  });
  failedStream.push("音频丢失测试。");
  await expect(failedStream.finish()).rejects.toThrow("On-device speech stopped (lost).");
  expect(failed.stats().activeListeners).toBe(0);

  // Fallback when PLAYHEAD_EVENT subscribe fails: unscoped speaking:0 lost after speaking:1 fails promptly.
  const noPlayhead = fakeBridge({
    failPlayheadSubscribe: true,
    onBegin: async () => 4,
    onClose: async () => {
      queueMicrotask(() => {
        noPlayhead.emit({ kind: "speaking", value: 1 });
        noPlayhead.emit({ kind: "speaking", value: 0, reason: "lost" });
      });
    },
  });
  const noPlayheadStream = createNativeSpeechStream({
    bridge: noPlayhead.bridge,
    startupTimeoutMs: 5_000,
  });
  noPlayheadStream.push("无 playhead 回退测试。");
  await expect(noPlayheadStream.finish()).rejects.toThrow("On-device speech stopped (lost).");
  expect(noPlayhead.stats()).toEqual({
    activeListeners: 0,
    subscriptions: 1,
    unregisters: 1,
  });
});
