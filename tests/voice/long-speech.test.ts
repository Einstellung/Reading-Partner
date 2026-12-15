import { expect, test } from "bun:test";
import {
  createLongSpeechSession,
  PLAYHEAD_EVENT,
  playheadProgressAt,
  SET_NOW_PLAYING,
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_POSITION,
  SPEAK_PUSH_BATCH,
  SPEAK_STOP,
  SPEECH_EVENT,
  type LongSpeechBridge,
  type NativePlayheadEvent,
  type NativeSpeechPosition,
  type RemoteControlAction,
} from "../../src/voice";

function createFakeLongSpeechBridge() {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Map<string, (event: unknown) => void>();
  let nextUtterance = 1;
  let nativePos: NativeSpeechPosition = {
    speaking: false,
    utterance: 0,
    index: -1,
    charOffset: 0,
    playedMs: 0,
  };

  const bridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) {
        const id = nextUtterance++;
        return id as T;
      }
      if (command === SPEAK_PUSH_BATCH) {
        const texts = (args?.texts as string[] | undefined) ?? [];
        return texts.length as T;
      }
      if (command === SPEAK_POSITION) {
        return nativePos as T;
      }
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      listeners.set(event, cb);
      return {
        async unregister() {
          listeners.delete(event);
        },
      };
    },
  };

  return {
    bridge,
    calls,
    emitSpeech(ev: { kind: "speaking"; value: 0 | 1; reason?: string }) {
      listeners.get(SPEECH_EVENT)?.(ev);
    },
    emitPlayhead(ev: NativePlayheadEvent) {
      listeners.get(PLAYHEAD_EVENT)?.(ev);
    },
    setNativePosition(pos: NativeSpeechPosition) {
      nativePos = pos;
    },
  };
}

test("LongSpeechSession queues batch, tracks authoritative scheduled/played playhead, and skips blanks", async () => {
  const fake = createFakeLongSpeechBridge();
  let now = 1000;
  const started: Array<[number, string]> = [];
  const ended: Array<[number, string]> = [];
  let finished = 0;

  const session = createLongSpeechSession({
    bridge: fake.bridge,
    clock: { now: () => now },
    onSegmentStart: (index, id) => started.push([index, id]),
    onSegmentEnd: (index, id) => ended.push([index, id]),
    onFinished: () => {
      finished += 1;
    },
  });

  await session.start(
    [
      { id: "s0", spokenText: "第一句 [p.12]。" },
      { id: "s1", spokenText: "   " },
      { id: "s2", spokenText: "第三句。" },
    ],
    0,
    1.2,
    { closed: true },
  );

  expect(fake.calls).toEqual([
    { command: SPEAK_BEGIN, args: { rate: 1.2 } },
    { command: SPEAK_PUSH_BATCH, args: { texts: ["第一句。", "第三句。"] } },
    { command: SPEAK_CLOSE, args: undefined },
  ]);
  expect(started).toEqual([[0, "s0"]]);
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 0,
    segmentId: "s0",
    startedAtMs: null,
    durationMs: null,
  });

  // Authoritative timing arrives from native SpeechOut
  fake.emitPlayhead({
    kind: "scheduled",
    utterance: 1,
    index: 0,
    startsInMs: 100,
    durationMs: 1000,
    complete: true,
  });
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 0,
    segmentId: "s0",
    startedAtMs: 1100,
    durationMs: 1000,
  });
  expect(playheadProgressAt(session.getSnapshot(), 1000)).toBe(0);
  expect(playheadProgressAt(session.getSnapshot(), 1600)).toBeCloseTo(0.5, 5);
  expect(playheadProgressAt(session.getSnapshot(), 2500)).toBe(1);

  // Scheduled timing for pre-rendered native index 1 (logical s2) is buffered before played arrives
  now = 2100;
  fake.emitPlayhead({
    kind: "scheduled",
    utterance: 1,
    index: 1,
    startsInMs: 50,
    durationMs: 800,
    complete: true,
  });
  fake.emitPlayhead({ kind: "played", utterance: 1, index: 0 });

  expect(ended).toEqual([[0, "s0"]]);
  expect(started).toEqual([
    [0, "s0"],
    [2, "s2"],
  ]);
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 2,
    segmentId: "s2",
    startedAtMs: 2150,
    durationMs: 800,
  });

  fake.emitPlayhead({ kind: "played", utterance: 1, index: 1 });
  fake.emitSpeech({ kind: "speaking", value: 0, reason: "done" });
  expect(ended).toEqual([
    [0, "s0"],
    [2, "s2"],
  ]);
  expect(finished).toBe(1);
  expect(session.getSnapshot().status).toBe("finished");

  await session.dispose();
});

test("LongSpeechSession handles streaming append, waiting state, syncFromNative, remote, interruption, and NowPlaying", async () => {
  const fake = createFakeLongSpeechBridge();
  const remoteActions: RemoteControlAction[] = [];
  const interruptions: Array<["began" | "ended", boolean]> = [];
  const routePauses: string[] = [];
  const waitingAt: number[] = [];
  const started: number[] = [];

  const session = createLongSpeechSession({
    bridge: fake.bridge,
    onSegmentStart: (idx) => started.push(idx),
    onWaiting: (idx) => waitingAt.push(idx),
    onRemote: (action) => remoteActions.push(action),
    onInterruption: (state, shouldResume) => interruptions.push([state, shouldResume]),
    onRoutePause: (reason) => routePauses.push(reason),
  });

  const openList = [{ id: "s0", spokenText: "开场白。" }];
  await session.start(openList, 0, 1, { closed: false });
  expect(fake.calls.some((c) => c.command === SPEAK_CLOSE)).toBe(false);

  // Finish s0 while stream is still open -> waiting
  fake.emitPlayhead({ kind: "played", utterance: 1, index: 0 });
  expect(session.getSnapshot().status).toBe("waiting");
  expect(waitingAt).toEqual([1]);

  // Restart with streaming open session and append second batch + close
  const growing = [
    { id: "s0", spokenText: "第一句。" },
    { id: "s1", spokenText: "第二句。" },
  ];
  await session.start(growing, 0, 1, { closed: false });
  await session.append(
    [...growing, { id: "s2", spokenText: "收尾。" }],
    { closed: true },
  );
  expect(fake.calls.filter((c) => c.command === SPEAK_PUSH_BATCH).map((c) => c.args)).toEqual([
    { texts: ["开场白。"] },
    { texts: ["第一句。", "第二句。"] },
    { texts: ["收尾。"] },
  ]);
  expect(fake.calls.some((c) => c.command === SPEAK_CLOSE)).toBe(true);

  // Foreground sync reconciles index without missing events
  fake.setNativePosition({
    speaking: true,
    utterance: 2,
    index: 2,
    charOffset: 0,
    playedMs: 1200,
  });
  await session.syncFromNative();
  expect(session.getSnapshot()).toMatchObject({ status: "playing", index: 2, segmentId: "s2" });
  expect(started[started.length - 1]).toBe(2);

  // Lock-screen NowPlaying sync
  await session.updateNowPlaying({
    title: "超越百岁",
    subtitle: "第一幕",
    playing: true,
    rate: 1.5,
    durationMs: 2400,
  });
  expect(fake.calls[fake.calls.length - 1]).toEqual({
    command: SET_NOW_PLAYING,
    args: {
      title: "超越百岁",
      subtitle: "第一幕",
      playing: true,
      rate: 1.5,
      durationMs: 2400,
    },
  });

  // Remote & audio interruptions
  fake.emitPlayhead({ kind: "remote", action: "next" });
  expect(remoteActions).toEqual(["next"]);

  fake.emitPlayhead({ kind: "interruption", state: "began", shouldResume: false });
  await new Promise((r) => setTimeout(r, 0));
  expect(session.getSnapshot().status).toBe("paused");
  expect(fake.calls.some((c) => c.command === SPEAK_STOP)).toBe(true);
  fake.emitPlayhead({ kind: "interruption", state: "ended", shouldResume: true });
  expect(interruptions).toEqual([
    ["began", false],
    ["ended", true],
  ]);

  // Route pause (headphones unplugged)
  await session.start([{ id: "s0", spokenText: "恢复中。" }], 0, 1, { closed: true });
  fake.emitPlayhead({ kind: "route-pause", reason: "headphones-unplugged" });
  expect(routePauses).toEqual(["headphones-unplugged"]);
  expect(session.getSnapshot().status).toBe("paused");

  await session.dispose();
});
