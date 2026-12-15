import { expect, test } from "bun:test";
import {
  createBroadcasterRole,
  createNarratorRole,
  createStation,
  resetRadioStation,
  type AnnouncerEvent,
  type BroadcastSegment,
  type Program,
} from "../../src/radio-station";
import { createVoiceArbiter } from "../../src/voice/arbiter";
import {
  PLAYHEAD_EVENT,
  SET_NOW_PLAYING,
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_POSITION,
  SPEAK_PUSH_BATCH,
  type LongSpeechBridge,
  type NativePlayheadEvent,
} from "../../src/voice";
import type { PlaybackRate, SpeakSentenceFn } from "../../src/voice/playback";

function createControlledSpeaker() {
  const calls: Array<{
    text: string;
    rate: PlaybackRate;
    signal: AbortSignal;
    finish(): void;
    fail(err: Error): void;
  }> = [];

  const speakSentence: SpeakSentenceFn = (text, rate, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
        return;
      }
      const onAbort = () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      calls.push({
        text,
        rate,
        signal,
        finish: () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        },
        fail: (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
      });
    });

  return { calls, speakSentence };
}

function makeProgram(
  segments: BroadcastSegment[],
  options: {
    id?: string;
    title?: string;
    total?: number | null;
    role?: ReturnType<typeof createNarratorRole> | ReturnType<typeof createBroadcasterRole>;
  } = {},
): Program & { push(seg: BroadcastSegment): void; finishStream(): void } {
  const items = [...segments];
  let total: number | null = options.total !== undefined ? options.total : items.length;
  const listeners = new Set<() => void>();

  return {
    id: options.id ?? "prog-1",
    title: options.title ?? "Test Program",
    subtitle: "Sub",
    role: options.role ?? createNarratorRole(),
    segmentAt: (index) => items[index] ?? null,
    totalSegments: () => total,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    push(seg) {
      items.push(seg);
      for (const fn of [...listeners]) fn();
    },
    finishStream() {
      total = items.length;
      for (const fn of [...listeners]) fn();
    },
  };
}

test("Station tunes a Narrator program, plays segments, updates nowPlaying, and finishes", async () => {
  const arbiter = createVoiceArbiter();
  const speaker = createControlledSpeaker();
  const station = createStation({ arbiter, speakSentence: speaker.speakSentence });
  const events: AnnouncerEvent[] = [];
  station.subscribeEvents((e) => events.push(e));

  const prog = makeProgram([
    { id: "s1", text: "第一句。" },
    { id: "s2", text: "第二句。" },
  ]);

  await station.tune(prog);
  expect(station.getSnapshot().playing).toBe(true);
  expect(station.getSnapshot().nowPlaying).toEqual({
    programId: "prog-1",
    title: "Test Program",
    subtitle: "Sub",
    playing: true,
    rate: 1,
    segmentIndex: 0,
    totalSegments: 2,
  });

  speaker.calls[0].finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(station.getSnapshot().segmentIndex).toBe(1);

  speaker.calls[1].finish();
  await Promise.resolve();
  await Promise.resolve();

  expect(station.getSnapshot().status).toBe("finished");
  expect(station.getSnapshot().playing).toBe(false);
  expect(arbiter.current()).toBeNull();
  expect(
    events.filter((e) => e.kind === "segment-start" || e.kind === "segment-end").map((e) => `${e.kind}:${e.index}`),
  ).toEqual(["segment-start:0", "segment-end:0", "segment-start:1", "segment-end:1"]);
});

test("Announcer waits on streaming program and resumes when new segment arrives", async () => {
  const arbiter = createVoiceArbiter();
  const speaker = createControlledSpeaker();
  const station = createStation({ arbiter, speakSentence: speaker.speakSentence });

  const prog = makeProgram([{ id: "s1", text: "开场。" }], { total: null });
  await station.tune(prog);
  speaker.calls[0].finish();
  await Promise.resolve();
  await Promise.resolve();

  expect(station.getSnapshot().status).toBe("waiting");
  expect(station.getSnapshot().segmentIndex).toBe(1);

  prog.push({ id: "s2", text: "流式续段。" });
  await Promise.resolve();
  await Promise.resolve();

  expect(station.getSnapshot().status).toBe("playing");
  expect(speaker.calls[1]?.text).toBe("流式续段。");

  prog.finishStream();
  speaker.calls[1].finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(station.getSnapshot().status).toBe("finished");
});

test("Broadcaster handles call-in utterance interruption, speaks reply, and resumes or skips", async () => {
  const arbiter = createVoiceArbiter();
  const speaker = createControlledSpeaker();
  const station = createStation({ arbiter, speakSentence: speaker.speakSentence });
  const events: AnnouncerEvent[] = [];
  station.subscribeEvents((e) => events.push(e));

  const seenQuestions: Array<{ text: string; segmentId: string; index: number }> = [];
  const role = createBroadcasterRole({
    onUtterance: async (text, at) => {
      seenQuestions.push({ text, ...at });
      if (text === "跳过") return { action: "skip" };
      if (text === "暂停") return { action: "pause" };
      return { reply: "这是解答。", action: "resume" };
    },
  });

  const prog = makeProgram(
    [
      { id: "s1", text: "第一段。" },
      { id: "s2", text: "第二段。" },
      { id: "s3", text: "第三段。" },
    ],
    { role },
  );

  await station.tune(prog);
  speaker.calls[0].finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(station.getSnapshot().segmentIndex).toBe(1);

  // Utterance at segment 1: stops s2, asks role, speaks reply, then resumes at s2.
  const handling = station.submitUtterance("为什么？");
  expect(speaker.calls[1].signal.aborted).toBe(true);
  await Promise.resolve();
  await Promise.resolve();
  // Reply is now speaking.
  expect(speaker.calls[2].text).toBe("这是解答。");
  speaker.calls[2].finish();
  await handling;

  expect(seenQuestions).toEqual([{ text: "为什么？", segmentId: "s2", index: 1 }]);
  expect(station.getSnapshot().segmentIndex).toBe(1);
  expect(station.getSnapshot().status).toBe("playing");
  expect(speaker.calls[3].text).toBe("第二段。");

  // Skip jumps to s3.
  await station.submitUtterance("跳过");
  expect(station.getSnapshot().segmentIndex).toBe(2);
  expect(speaker.calls[4].text).toBe("第三段。");

  // Pause keeps s3 and releases arbiter lease.
  await station.submitUtterance("暂停");
  expect(station.getSnapshot().status).toBe("paused");
  expect(station.getSnapshot().segmentIndex).toBe(2);
  expect(arbiter.current()).toBeNull();
});

test("VoiceArbiter preemption aborts playback and emits preempted interruption", async () => {
  const arbiter = createVoiceArbiter();
  const speaker = createControlledSpeaker();
  const station = createStation({ arbiter, speakSentence: speaker.speakSentence });
  const events: AnnouncerEvent[] = [];
  station.subscribeEvents((e) => events.push(e));

  await station.tune(makeProgram([{ id: "s1", text: "讲书中。" }]));
  expect(station.getSnapshot().playing).toBe(true);

  const dictation = await arbiter.acquire({ owner: "dictation", mode: "dictation" });
  expect(dictation).not.toBeNull();
  expect(speaker.calls[0].signal.aborted).toBe(true);
  expect(station.getSnapshot().status).toBe("paused");
  expect(events).toContainEqual({
    kind: "interrupted",
    programId: "prog-1",
    index: 0,
    reason: "preempted",
  });
  await dictation!.release();
});

test("setDuplex upgrades and downgrades the active radio lease without preempting", async () => {
  const arbiter = createVoiceArbiter();
  const speaker = createControlledSpeaker();
  const station = createStation({ arbiter, speakSentence: speaker.speakSentence });
  const events: AnnouncerEvent[] = [];
  station.subscribeEvents((e) => events.push(e));

  await station.tune(makeProgram([{ id: "s1", text: "第一段。" }]));
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });

  await station.setDuplex(true);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "duplex" });
  expect(station.getSnapshot().duplex).toBe(true);
  expect(speaker.calls[0].signal.aborted).toBe(false);

  await station.setDuplex(false);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });
  expect(events.some((e) => e.kind === "interrupted")).toBe(false);
});

test("Station integrates LongSpeechBridge for playhead timing, Now Playing sync, remote controls, and syncFromNative", async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  let playheadCb: ((event: unknown) => void) | null = null;
  let now = 2000;

  const longSpeechBridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return 10 as T;
      if (command === SPEAK_PUSH_BATCH) {
        return (((args?.texts as string[]) ?? []).length) as T;
      }
      if (command === SPEAK_POSITION) {
        return { speaking: true, utterance: 10, index: 1, charOffset: 0, playedMs: 600 } as T;
      }
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      if (event === PLAYHEAD_EVENT) playheadCb = cb;
      return { async unregister() {} };
    },
  };

  const station = createStation({
    arbiter: createVoiceArbiter(),
    longSpeechBridge,
    longSpeechClock: { now: () => now },
  });

  await station.tune(
    makeProgram([
      { id: "s1", text: "第一段。" },
      { id: "s2", text: "第二段。" },
    ]),
  );

  expect(calls.some((c) => c.command === SPEAK_PUSH_BATCH)).toBe(true);
  expect(calls.some((c) => c.command === SPEAK_CLOSE)).toBe(true);
  expect(calls.some((c) => c.command === SET_NOW_PLAYING && c.args?.playing === true)).toBe(true);

  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({
    kind: "scheduled",
    utterance: 10,
    index: 0,
    startsInMs: 0,
    durationMs: 900,
    complete: true,
  });

  expect(station.getSnapshot().playhead).toMatchObject({
    status: "playing",
    segmentId: "s1",
    startedAtMs: 2000,
    durationMs: 900,
  });

  await station.syncFromNative();
  expect(station.getSnapshot().segmentIndex).toBe(1);

  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({
    kind: "remote",
    action: "pause",
  });
  await new Promise((r) => setTimeout(r, 0));
  expect(station.getSnapshot().status).toBe("paused");

  await station.dispose();
  await resetRadioStation();
});

test("Announcer rejects stale concurrent submitUtterance response after newer utterance takes over", async () => {
  const calls: string[] = [];
  let unregistered = 0;
  let releaseFirstPause!: () => void;
  let pauseCount = 0;

  const longSpeechBridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push(command);
      if (command === SPEAK_BEGIN) return 1 as T;
      if (command === SPEAK_PUSH_BATCH) return (((args?.texts as string[]) ?? []).length) as T;
      if (command === "plugin:voice|speak_stop") {
        pauseCount += 1;
        if (pauseCount === 1) {
          await new Promise<void>((r) => {
            releaseFirstPause = r;
          });
        }
      }
      return undefined as T;
    },
    async subscribe() {
      return {
        async unregister() {
          unregistered += 1;
        },
      };
    },
  };

  const asked: string[] = [];
  const station = createStation({
    arbiter: createVoiceArbiter(),
    longSpeechBridge,
  });

  await station.tune(
    makeProgram([{ id: "s1", text: "第一段。" }], {
      role: createBroadcasterRole({
        onUtterance: async (text) => {
          asked.push(text);
          return { action: "pause" };
        },
      }),
    }),
  );

  const pA = station.submitUtterance("问题A");
  await new Promise((r) => setTimeout(r, 0));
  const pB = station.submitUtterance("问题B");
  releaseFirstPause();

  const [resA, resB] = await Promise.all([pA, pB]);
  expect(resA).toBeNull();
  expect(resB).toEqual({ action: "pause" });
  expect(asked).toEqual(["问题B"]);

  await station.dispose();
  expect(unregistered).toBe(2);
});
