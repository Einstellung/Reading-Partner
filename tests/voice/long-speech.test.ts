import { expect, test } from "bun:test";
import {
  createLongSpeechSession,
  PLAYHEAD_EVENT,
  playheadProgressAt,
  SET_NOW_PLAYING,
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PAUSE,
  SPEAK_POSITION,
  SPEAK_PUSH_BATCH,
  SPEAK_RESUME,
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
    { command: SPEAK_PUSH_BATCH, args: { texts: ["第一句。", "第三句。"], utterance: 1 } },
    { command: SPEAK_CLOSE, args: { utterance: 1 } },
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
    { texts: ["开场白。"], utterance: 1 },
    { texts: ["第一句。", "第二句。"], utterance: 2 },
    { texts: ["收尾。"], utterance: 2 },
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

test("LongSpeechSession prevents stale races, signed streaming timing rewind, manual-pause interruption auto-play, and EOF skip leaks", async () => {
  const interruptions: Array<["began" | "ended", boolean]> = [];
  let now = 3000;
  let releaseBegin1!: (utt: number) => void;
  let pendingBegin = false;
  const invokes: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Map<string, (ev: unknown) => void>();

  const bridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      invokes.push({ command, args });
      if (command === SPEAK_BEGIN) {
        if (!pendingBegin) {
          pendingBegin = true;
          return await new Promise<number>((resolve) => {
            releaseBegin1 = resolve;
          }) as T;
        }
        return 2 as T;
      }
      if (command === SPEAK_PUSH_BATCH) {
        return (((args?.texts as string[]) ?? []).length) as T;
      }
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      listeners.set(event, cb);
      return { async unregister() {} };
    },
  };

  const session = createLongSpeechSession({
    bridge,
    clock: { now: () => now },
    onInterruption: (s, r) => interruptions.push([s, r]),
  });

  // Race: start A is in flight while B starts; A's late SPEAK_BEGIN resolves and must stop only utterance 1, never utterance 2!
  const pA = session.start([{ id: "a", spokenText: "旧轮。" }], 0, 1);
  await new Promise((r) => setTimeout(r, 0));
  await session.start([{ id: "b", spokenText: "新轮。" }], 0, 1);
  releaseBegin1(1);
  await pA;

  expect(session.getSnapshot()).toMatchObject({ status: "playing", segmentId: "b" });
  expect(invokes).toContainEqual({ command: SPEAK_STOP, args: { utterance: 1 } });
  expect(invokes).not.toContainEqual({ command: SPEAK_STOP, args: { utterance: 2 } });

  // Streaming scheduled chunk keeps earlier startedAtMs and allows signed startsInMs
  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "scheduled",
    utterance: 2,
    index: 0,
    startsInMs: 50,
    durationMs: 400,
    complete: false,
  } satisfies NativePlayheadEvent);
  now = 3600;
  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "scheduled",
    utterance: 2,
    index: 0,
    startsInMs: -550,
    durationMs: 900,
    complete: true,
  } satisfies NativePlayheadEvent);
  expect(session.getSnapshot().startedAtMs).toBe(3050);
  expect(session.getSnapshot().durationMs).toBe(900);

  // Underrun on closed turn -> error (not finished); stale utterance ended is ignored
  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "ended",
    utterance: 1,
    reason: "done",
  } satisfies NativePlayheadEvent);
  expect(session.getSnapshot().status).toBe("playing");

  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "ended",
    utterance: 2,
    reason: "underrun",
  } satisfies NativePlayheadEvent);
  expect(session.getSnapshot().status).toBe("error");

  // Manual pause before interruption: ended(shouldResume=true) must NOT tell caller to auto-resume
  await session.start([{ id: "c", spokenText: "手动停。" }], 0, 1);
  await session.pause();
  listeners.get(PLAYHEAD_EVENT)?.({ kind: "interruption", state: "began", shouldResume: false });
  listeners.get(PLAYHEAD_EVENT)?.({ kind: "interruption", state: "ended", shouldResume: true });
  expect(interruptions).toEqual([
    ["began", false],
    ["ended", false],
  ]);

  // Blank/EOF start stops any active utterance cleanly instead of leaving old turn playing
  await session.start([{ id: "d", spokenText: "正在播。" }], 0, 1);
  await session.start([{ id: "d", spokenText: "正在播。" }], 1, 1, { closed: true });
  expect(session.getSnapshot().status).toBe("finished");
  expect(invokes.filter((c) => c.command === SPEAK_STOP).length).toBeGreaterThanOrEqual(2);

  await session.dispose();
});

test("LongSpeechSession invokes SPEAK_STOP when native ends a turn with reason lost", async () => {
  const fake = createFakeLongSpeechBridge();
  const session = createLongSpeechSession({ bridge: fake.bridge });

  await session.start(
    [
      { id: "s0", spokenText: "第一句。" },
      { id: "s1", spokenText: "第二句。" },
    ],
    0,
    1,
    { closed: true },
  );

  fake.emitPlayhead({ kind: "ended", utterance: 1, reason: "lost" });
  expect(session.getSnapshot().status).toBe("paused");
  expect(fake.calls).toContainEqual({ command: SPEAK_STOP, args: { utterance: 1 } });

  await session.dispose();
});

test("LongSpeechSession supports sample-accurate native pause/resume, clock shifting, seek/rate override, hardStop, and fallback", async () => {
  let now = 1000;
  let nextUtterance = 1;
  let resumeOk = true;
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Map<string, (ev: unknown) => void>();

  const bridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return nextUtterance++ as T;
      if (command === SPEAK_PUSH_BATCH) return (((args?.texts as string[]) ?? []).length) as T;
      if (command === SPEAK_PAUSE) return true as T;
      if (command === SPEAK_RESUME) return resumeOk as T;
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      listeners.set(event, cb);
      return { async unregister() {} };
    },
  };

  const session = createLongSpeechSession({ bridge, clock: { now: () => now } });
  const segments = [
    { id: "s0", spokenText: "第一句很长的内容。" },
    { id: "s1", spokenText: "第二句接续的内容。" },
  ];

  await session.start(segments, 0, 1, { closed: true });
  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "scheduled",
    utterance: 1,
    index: 0,
    startsInMs: 0,
    durationMs: 4000,
    complete: true,
  } satisfies NativePlayheadEvent);
  expect(playheadProgressAt(session.getSnapshot(), 2000)).toBeCloseTo(0.25, 5);

  // Pause at t=2000 (progress 0.25) -> stays on utterance 1 without SPEAK_STOP
  now = 2000;
  await session.pause();
  expect(session.getSnapshot().status).toBe("paused");
  expect(calls).toContainEqual({ command: SPEAK_PAUSE, args: { utterance: 1 } });
  expect(calls.some((c) => c.command === SPEAK_STOP)).toBe(false);

  // A pre-rendered next sentence arriving while paused anchors to pausedAtMs (2000)
  now = 4500;
  listeners.get(PLAYHEAD_EVENT)?.({
    kind: "scheduled",
    utterance: 1,
    index: 1,
    startsInMs: 3000,
    durationMs: 2000,
    complete: true,
  } satisfies NativePlayheadEvent);

  // Resume at t=7000 (paused for 5000ms) -> startedAtMs shifts from 1000 to 6000, preserving 0.25 progress
  now = 7000;
  expect(await session.resume()).toBe(true);
  expect(calls).toContainEqual({ command: SPEAK_RESUME, args: { utterance: 1 } });
  expect(calls.some((c) => c.command === SPEAK_STOP)).toBe(false);
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 0,
    startedAtMs: 6000,
    durationMs: 4000,
  });
  expect(playheadProgressAt(session.getSnapshot(), 7000)).toBeCloseTo(0.25, 5);

  // Subsequent sentence scheduled while paused also shifted by +5000ms (2000 + 3000 + 5000 = 10000)
  listeners.get(PLAYHEAD_EVENT)?.({ kind: "played", utterance: 1, index: 0 });
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 1,
    startedAtMs: 10000,
    durationMs: 2000,
  });

  // Pause again and resume via session.start(sameSegments, sameIndex, sameRate) fast path
  now = 11000;
  await session.pause();
  now = 13000;
  await session.start(segments, 1, 1, { closed: true });
  expect(nextUtterance).toBe(2);
  expect(session.getSnapshot()).toMatchObject({
    status: "playing",
    index: 1,
    startedAtMs: 12000,
  });

  // Rate change while natively paused stops paused utterance and opens utterance 2
  await session.pause();
  await session.start(segments, 1, 1.5, { closed: true });
  expect(calls).toContainEqual({ command: SPEAK_STOP, args: { utterance: 1 } });
  expect(nextUtterance).toBe(3);

  // Seek while natively paused stops paused utterance 2 and opens utterance 3
  await session.pause();
  await session.start(segments, 0, 1.5, { closed: true });
  expect(calls).toContainEqual({ command: SPEAK_STOP, args: { utterance: 2 } });
  expect(nextUtterance).toBe(4);

  // hardStop skips SPEAK_PAUSE and stops directly
  const countBeforeHardStop = calls.length;
  await session.pause({ hardStop: true });
  const afterHardStop = calls.slice(countBeforeHardStop);
  expect(afterHardStop).toEqual([{ command: SPEAK_STOP, args: { utterance: 3 } }]);

  // Resume returning false cleans up with SPEAK_STOP and allows fallback start()
  await session.start(segments, 0, 1, { closed: true });
  await session.pause();
  resumeOk = false;
  expect(await session.resume()).toBe(false);
  expect(calls).toContainEqual({ command: SPEAK_STOP, args: { utterance: 4 } });
  await session.start(segments, 0, 1, { closed: true });
  expect(nextUtterance).toBe(6);

  await session.dispose();
});
