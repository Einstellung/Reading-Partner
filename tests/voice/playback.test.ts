import { expect, test } from "bun:test";
import { createVoiceArbiter } from "../../src/voice/arbiter";
import {
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PUSH,
  SPEAK_STOP,
  createPlaybackSession,
  type NativeSpeechEvent,
  type NativeTtsBridge,
} from "../../src/voice/playback";

function createBridge(options: { autoFinish?: boolean } = {}) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Set<(e: NativeSpeechEvent) => void>();

  const bridge: NativeTtsBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return 1 as T;
      if (command === SPEAK_CLOSE && options.autoFinish) {
        queueMicrotask(() => {
          for (const cb of [...listeners]) {
            cb({ kind: "speaking", value: 1 });
            cb({ kind: "speaking", value: 0, reason: "done" });
          }
        });
      }
      return undefined as T;
    },
    async subscribe(_plugin, _event, cb) {
      listeners.add(cb);
      return {
        async unregister() {
          listeners.delete(cb);
        },
      };
    },
  };

  return {
    bridge,
    calls,
    emit(e: NativeSpeechEvent) {
      for (const cb of [...listeners]) cb(e);
    },
  };
}

test("PlaybackSession acquires radio lease, speaks, and releases on stop", async () => {
  const arbiter = createVoiceArbiter();
  const fake = createBridge({ autoFinish: true });
  const session = createPlaybackSession({ arbiter, bridge: fake.bridge });

  await session.speak("第一句开始讲书。", 1.2);

  expect(fake.calls).toEqual([
    { command: SPEAK_BEGIN, args: { rate: 1.2 } },
    { command: SPEAK_PUSH, args: { text: "第一句开始讲书。" } },
    { command: SPEAK_CLOSE, args: undefined },
  ]);
  expect(session.hasLease()).toBe(true);
  expect(session.isSpeaking()).toBe(false);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });

  await session.stop();
  expect(session.hasLease()).toBe(false);
  expect(arbiter.current()).toBeNull();
});

test("PlaybackSession aborts active speech and yields channel when dictation preempts", async () => {
  const arbiter = createVoiceArbiter();
  const fake = createBridge({ autoFinish: false });
  let preempted = 0;
  const session = createPlaybackSession({
    arbiter,
    bridge: fake.bridge,
    onPreempted: () => {
      preempted += 1;
    },
  });

  const speaking = session.speak("正在播放的长句子。", 1);
  await new Promise((r) => setTimeout(r, 10));
  fake.emit({ kind: "speaking", value: 1 });
  expect(session.isSpeaking()).toBe(true);

  const dictation = await arbiter.acquire({ owner: "dictation", mode: "dictation" });
  expect(dictation).not.toBeNull();
  await expect(speaking).rejects.toHaveProperty("name", "AbortError");
  expect(preempted).toBe(1);
  expect(session.hasLease()).toBe(false);
  expect(session.isSpeaking()).toBe(false);
  expect(fake.calls.map((c) => c.command)).toContain(SPEAK_STOP);

  await dictation!.release();
  await session.dispose();
});

test("PlaybackSession rejects without calling speak_begin when a call holds the channel", async () => {
  const arbiter = createVoiceArbiter();
  const fake = createBridge({ autoFinish: true });
  const callLease = await arbiter.acquire({ owner: "call", mode: "duplex" });
  const session = createPlaybackSession({ arbiter, bridge: fake.bridge });

  await expect(session.speak("不该发声。", 1)).rejects.toThrow("Audio channel is busy.");
  expect(fake.calls).toEqual([]);

  await callLease!.release();
  await session.dispose();
});
