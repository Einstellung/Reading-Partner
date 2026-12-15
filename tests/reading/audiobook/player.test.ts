import { expect, test } from "bun:test";
import {
  AudiobookPlayer,
  createCadenceSpeaker,
  createDefaultSpeakSentence,
  estimateSpeechDurationMs,
  type AudiobookPlaybackRate,
  type SpeakSentence,
} from "../../../src/reading/audiobook/player";
import type { NativeSpeechEvent, NativeTtsBridge } from "../../../src/reading/audiobook/native-tts";
import {
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PUSH,
} from "../../../src/voice/conversation";
import {
  PLAYHEAD_EVENT,
  SET_NOW_PLAYING,
  SPEAK_POSITION,
  SPEAK_PUSH_BATCH,
  type LongSpeechBridge,
  type NativePlayheadEvent,
} from "../../../src/voice/long-speech";
import type { AudiobookAct, AudiobookCursor, AudiobookLecture } from "../../../src/reading/audiobook/types";

function act(index: number, status: AudiobookAct["status"], ...texts: string[]): AudiobookAct {
  return {
    id: `act-${index}`,
    index,
    title: `Act ${index + 1}`,
    durationMinutes: 15,
    status,
    cards: [],
    sentences: texts.map((text, i) => ({ id: `sentence-${index}-${i}`, text, cardId: "card" })),
  };
}

function lecture(acts: AudiobookAct[], cursor: AudiobookCursor = {
  actIndex: 0,
  sentenceIndex: 0,
  updatedAt: 42,
}): AudiobookLecture {
  return {
    version: 1,
    bookId: "book",
    bookTitle: "Book",
    totalMinutes: 30,
    createdAt: 1,
    updatedAt: 42,
    acts,
    pinnedQas: [],
    cursor,
  };
}

function controlSpeech() {
  const calls: Array<{
    text: string;
    rate: AudiobookPlaybackRate;
    signal: AbortSignal;
    finish(): void;
    fail(error: Error): void;
  }> = [];
  // Deliberately keep calls pending after abort. A native callback may settle late.
  const speakSentence: SpeakSentence = (text, rate, signal) => new Promise((resolve, reject) => {
    calls.push({ text, rate, signal, finish: resolve, fail: reject });
  });
  return { calls, speakSentence };
}

test("starts on the saved cursor and narrates sentences and acts in order", async () => {
  const { calls, speakSentence } = controlSpeech();
  const initialCursor = { actIndex: 0, sentenceIndex: 1, updatedAt: 42 };
  const player = new AudiobookPlayer({
    lecture: lecture([
      act(0, "ready", "Earlier", "Start here", "Finish this act"),
      act(1, "ready", "Next act"),
    ], initialCursor),
    speakSentence,
  });
  const changes: Array<ReturnType<typeof player.getSnapshot>> = [];
  const narrating: boolean[] = [];
  const unsubscribe = player.subscribe((snapshot) => changes.push(snapshot));
  const unsubscribeNarrating = player.subscribeNarrating((value) => narrating.push(value));
  const initial = player.getSnapshot();
  expect(player.getSnapshot()).toBe(initial);
  expect(initial.cursor).toEqual(initialCursor);

  player.play();
  player.play();
  expect(player.isNarrating).toBe(true);
  expect(calls.map((call) => call.text)).toEqual(["Start here"]);

  calls[0].finish();
  await Promise.resolve();
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 0, sentenceIndex: 2 });
  calls[1].finish();
  await Promise.resolve();
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 1, sentenceIndex: 0 });
  calls[2].finish();
  await Promise.resolve();

  expect(calls.map((call) => call.text)).toEqual(["Start here", "Finish this act", "Next act"]);
  expect(player.getSnapshot().status).toBe("finished");
  expect(player.isNarrating).toBe(false);
  expect(narrating).toEqual([true, false]);
  expect(changes.map((snapshot) => snapshot.status)).toEqual(["playing", "playing", "playing", "finished"]);
  unsubscribe();
  unsubscribeNarrating();
  player.play();
  expect(calls[3].text).toBe("Earlier");
  expect(changes).toHaveLength(4);
  expect(narrating).toEqual([true, false]);
  player.dispose();
});

test("later subscribers receive a current snapshot when a listener immediately pauses", () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ lecture: lecture([act(0, "ready", "First")]), speakSentence });
  const statuses: string[] = [];
  const narrating: boolean[] = [];
  player.subscribe((snapshot) => {
    if (snapshot.isNarrating) player.pause();
  });
  const stop = player.subscribe((snapshot) => {
    expect(snapshot).toBe(player.getSnapshot());
    statuses.push(snapshot.status);
  });
  player.subscribeNarrating((value) => narrating.push(value));

  player.play();

  expect(statuses).toEqual(["paused"]);
  expect(narrating).toEqual([]);
  expect(calls).toHaveLength(0);
  stop();
  player.dispose();
});

test("pausing aborts the sentence and ignores its late completion after replay", async () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ lecture: lecture([act(0, "ready", "First", "Second")]), speakSentence });
  player.play();
  const interrupted = player.getSnapshot().cursor;
  player.pause();
  expect(calls[0].signal.aborted).toBe(true);
  expect(player.getSnapshot()).toMatchObject({ status: "paused", cursor: interrupted });

  player.play();
  calls[0].finish();
  await Promise.resolve();
  expect(calls.map((call) => call.text)).toEqual(["First", "First"]);
  expect(player.getSnapshot().cursor).toEqual(interrupted);
  expect(player.isNarrating).toBe(true);
  calls[1].finish();
  await Promise.resolve();
  expect(calls[2].text).toBe("Second");
  player.dispose();
});

test("seeks to sentences and acts, aborting only active speech", async () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({
    lecture: lecture([act(0, "ready", "First", "Second"), act(1, "ready", "Third", "Fourth")]),
    speakSentence,
  });
  player.seekToSentence(0, 1);
  expect(calls).toHaveLength(0);
  player.play();
  player.seekToSentence(1, 1);
  player.seekToAct(0);
  expect(calls.map((call) => call.text)).toEqual(["Second", "Fourth", "First"]);
  expect(calls.map((call) => call.signal.aborted)).toEqual([true, true, false]);

  calls[1].fail(new Error("late stale error"));
  await Promise.resolve();
  expect(player.getSnapshot()).toMatchObject({ status: "playing", error: null });
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 0, sentenceIndex: 0 });
  player.dispose();
});

test("restarts the same active sentence at each supported rate", async () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ lecture: lecture([act(0, "ready", "First", "Second")]), speakSentence });
  const narrating: boolean[] = [];
  player.subscribeNarrating((value) => narrating.push(value));
  player.setRate(1.2);
  expect(calls).toHaveLength(0);
  player.play();
  player.setRate(1.5);
  player.setRate(1);
  player.setRate(1);

  const cursor = player.getSnapshot().cursor;
  expect(calls.map(({ text, rate }) => ({ text, rate }))).toEqual([
    { text: "First", rate: 1.2 },
    { text: "First", rate: 1.5 },
    { text: "First", rate: 1 },
  ]);
  expect(calls.map((call) => call.signal.aborted)).toEqual([true, true, false]);
  calls[0].finish();
  calls[1].finish();
  await Promise.resolve();
  expect(player.getSnapshot()).toMatchObject({ cursor, rate: 1, status: "playing" });
  expect(narrating).toEqual([true]);
  calls[2].finish();
  await Promise.resolve();
  expect(calls[3]).toMatchObject({ text: "Second", rate: 1 });
  player.dispose();
});

test("interrupts for Q&A and restores the exact act, sentence and timestamp", async () => {
  const { calls, speakSentence } = controlSpeech();
  const saved = { actIndex: 1, sentenceIndex: 1, updatedAt: 918 };
  const book = lecture([act(0, "ready", "First"), act(1, "ready", "Third", "Resume here", "Next")], saved);
  const player = new AudiobookPlayer({ lecture: book, speakSentence });
  player.play();
  expect(player.interruptForQa()).toEqual(saved);
  expect(calls[0].signal.aborted).toBe(true);
  expect(player.isNarrating).toBe(false);

  player.seekToAct(0);
  player.setLecture({ ...book, cursor: { actIndex: 0, sentenceIndex: 0, updatedAt: 1234 } });
  calls[0].finish();
  await Promise.resolve();
  expect(calls).toHaveLength(1);

  player.resumeAfterQa();
  player.resumeAfterQa();
  expect(player.getSnapshot().cursor).toEqual(saved);
  expect(player.isNarrating).toBe(true);
  expect(calls.map((call) => call.text)).toEqual(["Resume here", "Resume here"]);
  calls[1].finish();
  await Promise.resolve();
  expect(calls[2].text).toBe("Next");
  player.dispose();
});

test("waits for a streamed act to be ready with sentences and resumes automatically", async () => {
  const { calls, speakSentence } = controlSpeech();
  const first = act(0, "ready", "First");
  const player = new AudiobookPlayer({ lecture: lecture([first, act(1, "pending")]), speakSentence });
  const narrating: boolean[] = [];
  const stop = player.subscribeNarrating((value) => narrating.push(value));

  player.play();
  calls[0].finish();
  await Promise.resolve();
  const waitingCursor = player.getSnapshot().cursor;
  expect(waitingCursor).toMatchObject({ actIndex: 1, sentenceIndex: 0 });
  expect(player.getSnapshot().status).toBe("waiting");
  expect(player.isNarrating).toBe(false);
  player.setLecture(lecture([first]));
  player.setLecture(lecture([first, act(1, "generating", "Draft")]));
  player.setLecture(lecture([first, act(1, "ready")]));
  expect(calls).toHaveLength(1);
  expect(narrating).toEqual([true, false]);

  const ready = lecture([first, act(1, "ready", "Second")]);
  player.setLecture(ready);
  player.setLecture({ ...ready, updatedAt: 100 });
  expect(player.getSnapshot().cursor).toEqual(waitingCursor);
  expect(calls.map((call) => call.text)).toEqual(["First", "Second"]);
  expect(player.isNarrating).toBe(true);
  expect(narrating).toEqual([true, false, true]);
  stop();
  player.dispose();
  expect(narrating).toEqual([true, false, true]);
});

test("pausing while waiting prevents an arriving act from playing on its own", () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ speakSentence });
  player.play();
  expect(player.getSnapshot().status).toBe("waiting");
  player.setLecture(lecture([act(0, "generating")]));
  player.pause();
  player.setLecture(lecture([act(0, "ready", "First")]));
  expect(calls).toHaveLength(0);
  expect(player.getSnapshot().status).toBe("paused");

  player.play();
  expect(calls[0].text).toBe("First");
  player.dispose();
});

test("disposes active playback and ignores late completion and subsequent commands", async () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ lecture: lecture([act(0, "ready", "First", "Second")]), speakSentence });
  const narrating: boolean[] = [];
  player.subscribeNarrating((value) => narrating.push(value));
  player.play();
  player.dispose();
  const last = player.getSnapshot();
  expect(calls[0].signal.aborted).toBe(true);
  expect(narrating).toEqual([true, false]);
  calls[0].finish();
  await Promise.resolve();
  player.play();
  player.seekToSentence(0, 1);
  player.setRate(1.5);
  player.setLecture(lecture([act(0, "ready", "Replacement")]));
  player.resumeAfterQa();
  player.dispose();
  expect(calls).toHaveLength(1);
  expect(player.getSnapshot()).toBe(last);
});

test("the player can retry its current sentence after a speaker failure", async () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({ lecture: lecture([act(0, "ready", "First")]), speakSentence });
  player.play();
  calls[0].fail(new Error("native playback failed"));
  await Promise.resolve();
  expect(player.getSnapshot()).toMatchObject({
    status: "error",
    isNarrating: false,
    error: "native playback failed",
  });
  player.play();
  expect(calls[1].text).toBe("First");
  expect(player.getSnapshot()).toMatchObject({ status: "playing", error: null });
  player.dispose();
});

test("the cadence estimates multilingual text and respects the speech rate", () => {
  expect(estimateSpeechDurationMs("给我讲讲这本书")).toBeGreaterThan(estimateSpeechDurationMs("讲讲"));
  const text = "Give me a lecture about this book.";
  expect(estimateSpeechDurationMs(text, 1)).toBeGreaterThan(estimateSpeechDurationMs(text, 1.2));
  expect(estimateSpeechDurationMs(text, 1.2)).toBeGreaterThan(estimateSpeechDurationMs(text, 1.5));
});

test("cadence rejects both pre-aborted and in-flight signals", async () => {
  const cadence = createCadenceSpeaker();
  const controller = new AbortController();
  const speaking = cadence("This is a long enough sentence for the test to cancel.", 1, controller.signal);
  controller.abort();
  await expect(speaking).rejects.toHaveProperty("name", "AbortError");
  await expect(cadence("Already aborted", 1, controller.signal)).rejects.toHaveProperty("name", "AbortError");
});

test("the silent default advances at cadence without calling the native speaker", async () => {
  const { calls, speakSentence } = controlSpeech();
  const speak = createDefaultSpeakSentence({ silent: true, nativeSpeakSentence: speakSentence });
  await expect(speak("Hi.", 1.5, new AbortController().signal)).resolves.toBeUndefined();
  expect(calls).toHaveLength(0);
});

test("the player accepts a native TTS callback", () => {
  const { calls, speakSentence } = controlSpeech();
  const player = new AudiobookPlayer({
    lecture: lecture([act(0, "ready", "Native")]),
    nativeSpeakSentence: speakSentence,
    rate: 1.5,
  });
  player.play();
  expect(calls[0]).toMatchObject({ text: "Native", rate: 1.5 });
  player.dispose();
  expect(calls[0].signal.aborted).toBe(true);
});

test("the default speaker applies Web Speech rate and cancels speech on abort", async () => {
  class Utterance {
    rate = 1;
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    constructor(readonly text: string) {}
  }
  const spoken: Utterance[] = [];
  let cancelled = 0;
  const synthesis = {
    speak: (utterance: Utterance) => spoken.push(utterance),
    cancel: () => { cancelled += 1; },
  };
  const replacements = Object.entries({ speechSynthesis: synthesis, SpeechSynthesisUtterance: Utterance });
  const originals = replacements.map(([key]) => Object.getOwnPropertyDescriptor(globalThis, key));
  try {
    for (const [key, value] of replacements) Object.defineProperty(globalThis, key, { configurable: true, value });
    const speak = createDefaultSpeakSentence();
    const first = new AbortController();
    const complete = speak("First", 1.2, first.signal);
    expect(spoken[0]).toMatchObject({ text: "First", rate: 1.2 });
    spoken[0].onend?.();
    await complete;
    first.abort();
    expect(cancelled).toBe(0);

    const second = new AbortController();
    const aborted = speak("Second", 1.5, second.signal);
    expect(spoken[1]).toMatchObject({ text: "Second", rate: 1.5 });
    second.abort();
    await expect(aborted).rejects.toHaveProperty("name", "AbortError");
    expect(cancelled).toBe(1);
    expect(spoken[1].onend).toBeNull();
    expect(spoken[1].onerror).toBeNull();

    // Non-native fallback prepares text and strips [p.42] citations.
    const citedSpeak = createDefaultSpeakSentence({ hasNativeSpeech: () => false });
    const third = new AbortController();
    const citedComplete = citedSpeak("Look at this [p.42].", 1, third.signal);
    expect(spoken[2]).toMatchObject({ text: "Look at this.", rate: 1 });
    spoken[2].onend?.();
    await citedComplete;
  } finally {
    for (const [i, [key]] of replacements.entries()) {
      const original = originals[i];
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("createDefaultSpeakSentence routes native hosts through plugin:voice and propagates errors", async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  let listener: ((event: NativeSpeechEvent) => void) | null = null;
  let shouldFailBegin = false;

  const nativeBridge: NativeTtsBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) {
        if (shouldFailBegin) throw new Error("MOSS-Nano voice is not downloaded yet.");
        return 1 as T;
      }
      if (command === SPEAK_CLOSE) {
        queueMicrotask(() => {
          listener?.({ kind: "speaking", value: 1 });
          listener?.({ kind: "speaking", value: 0, reason: "done" });
        });
      }
      return undefined as T;
    },
    async subscribe(_plugin, _event, cb) {
      listener = cb;
      return {
        async unregister() {
          listener = null;
        },
      };
    },
  };

  const speak = createDefaultSpeakSentence({
    hasNativeSpeech: () => true,
    nativeBridge,
  });

  await speak("核心论点 [p.10]。", 1.5, new AbortController().signal);
  expect(calls).toEqual([
    { command: SPEAK_BEGIN, args: { rate: 1.5 } },
    { command: SPEAK_PUSH, args: { text: "核心论点。" } },
    { command: SPEAK_CLOSE, args: undefined },
  ]);

  shouldFailBegin = true;
  await expect(
    speak("第二句。", 1, new AbortController().signal),
  ).rejects.toThrow("MOSS-Nano voice is not downloaded yet.");
});

test("AudiobookPlayer with longSpeechBridge batches ready acts, appends streaming acts without restart, and handles lock-screen controls", async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  let playheadCb: ((event: unknown) => void) | null = null;
  let utterance = 0;

  const longSpeechBridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return ++utterance as T;
      if (command === SPEAK_PUSH_BATCH) return (((args?.texts as string[]) ?? []).length) as T;
      if (command === SPEAK_POSITION) {
        return { speaking: true, utterance, index: 1, charOffset: 0, playedMs: 500 } as T;
      }
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      if (event === PLAYHEAD_EVENT) playheadCb = cb;
      return { async unregister() {} };
    },
  };

  const initialLecture = lecture([
    act(0, "ready", "第一幕第一句。", "第一幕第二句。"),
    act(1, "generating"),
  ]);

  const player = new AudiobookPlayer({
    lecture: initialLecture,
    longSpeechBridge,
    longSpeechClock: { now: () => 5000 },
  });

  const flush = () => new Promise((r) => setTimeout(r, 0));

  player.play();
  await flush();

  expect(calls.filter((c) => c.command === SPEAK_PUSH_BATCH).map((c) => c.args)).toEqual([
    { texts: ["第一幕第一句。", "第一幕第二句。"], utterance: 1 },
  ]);
  expect(calls.some((c) => c.command === SPEAK_CLOSE)).toBe(false);

  // Streaming Act 2 becomes ready -> appended without calling SPEAK_BEGIN again!
  player.setLecture(
    lecture([
      act(0, "ready", "第一幕第一句。", "第一幕第二句。"),
      act(1, "ready", "第二幕开场。"),
    ]),
  );
  await flush();

  expect(calls.filter((c) => c.command === SPEAK_BEGIN).length).toBe(1);
  expect(calls.filter((c) => c.command === SPEAK_PUSH_BATCH).map((c) => c.args)).toEqual([
    { texts: ["第一幕第一句。", "第一幕第二句。"], utterance: 1 },
    { texts: ["第二幕开场。"], utterance: 1 },
  ]);
  expect(calls.some((c) => c.command === SPEAK_CLOSE)).toBe(true);

  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({
    kind: "scheduled",
    utterance: 1,
    index: 0,
    startsInMs: 0,
    durationMs: 1200,
    complete: true,
  });
  expect(player.getSnapshot().playhead).toMatchObject({
    segmentId: "act-0:sentence-0-0",
    startedAtMs: 5000,
    durationMs: 1200,
  });

  await player.syncFromNative();
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 0, sentenceIndex: 1 });

  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({
    kind: "remote",
    action: "next",
  });
  await flush();
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 1, sentenceIndex: 0 });

  player.dispose();
});

test("AudiobookPlayer seeks non-contiguous ready acts, advances waiting cursor past finished act, and honors canRemoteControl + clearNowPlaying", async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  let playheadCb: ((event: unknown) => void) | null = null;
  let utterance = 0;
  let remoteAllowed = false;

  const longSpeechBridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return ++utterance as T;
      if (command === SPEAK_PUSH_BATCH) return (((args?.texts as string[]) ?? []).length) as T;
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      if (event === PLAYHEAD_EVENT) playheadCb = cb;
      return { async unregister() {} };
    },
  };

  const player = new AudiobookPlayer({
    lecture: lecture([
      act(0, "ready", "第一幕。"),
      act(1, "generating"),
      act(2, "ready", "跳过第二幕先听第三幕。"),
    ]),
    longSpeechBridge,
    canRemoteControl: () => remoteAllowed,
  });

  const flush = () => new Promise((r) => setTimeout(r, 0));

  // Remote play ignored when canRemoteControl returns false
  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({ kind: "remote", action: "play" });
  await flush();
  expect(player.getSnapshot().status).toBe("idle");

  remoteAllowed = true;
  player.play();
  await flush();
  // Act 0 ends while Act 1 is generating -> waiting cursor advances to Act 1 (does not replay Act 0!)
  (playheadCb as ((ev: NativePlayheadEvent) => void) | null)?.({
    kind: "played",
    utterance: 1,
    index: 0,
  });
  await flush();
  expect(player.getSnapshot().status).toBe("waiting");
  expect(player.getSnapshot().cursor).toMatchObject({ actIndex: 1, sentenceIndex: 0 });

  // Seeking directly to non-contiguous ready Act 2 plays Act 2 instead of stalling on generating Act 1
  player.seekToAct(2);
  await flush();
  expect(calls.filter((c) => c.command === SPEAK_PUSH_BATCH).pop()?.args).toEqual({
    texts: ["跳过第二幕先听第三幕。"],
    utterance: 2,
  });

  player.clearNowPlaying();
  expect(calls[calls.length - 1]).toEqual({
    command: SET_NOW_PLAYING,
    args: { title: null, subtitle: null, playing: false, rate: 1 },
  });

  player.dispose();
});
