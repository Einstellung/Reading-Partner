import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import * as audiobook from "../../../../src/reading/audiobook";
import * as platform from "../../../../src/platform/app/platform";
import * as radioStation from "../../../../src/radio-station";
import { dispatchPull } from "../../../../src/platform/sync/pull-routes";
import {
  callExtra,
  callNarrating,
  resetCallHost,
  setCallNarrating,
} from "../../../../src/soul/voice/live/call-host";
import { resetVoiceArbiter, voiceArbiter, voiceReadiness } from "../../../../src/voice";
import { PLAYHEAD_EVENT, SPEAK_PAUSE, type LongSpeechBridge } from "../../../../src/voice/long-speech";
import { SPEAK_BEGIN, SPEAK_CLOSE, SPEAK_PUSH_BATCH, SPEAK_STOP, SPEECH_EVENT } from "../../../../src/voice/playback";
import { useDom } from "../../../support/dom";

const { act, cleanup, fireEvent, render, renderHook, waitFor } = await useDom();
const { AudiobookStage } = await import("../../../../src/ui/components/audiobook/AudiobookStage");
const { useAudiobookController } = await import(
  "../../../../src/ui/components/audiobook/use-audiobook-controller"
);

const BOOK_ID = "trade-wars-class-wars";
const BOOK_TITLE = "贸易战就是阶级战";
const FOCUS = "收入分配";
const PAGE = 42;
const QUESTION = "收入分配怎么影响贸易？";
const ANSWER = "分配影响居民消费，进而影响一国对净出口的依赖。";

function lectureFixture(): audiobook.AudiobookLecture {
  return {
    version: 1,
    bookId: BOOK_ID,
    bookTitle: BOOK_TITLE,
    focusPrompt: FOCUS,
    totalMinutes: 30,
    createdAt: 1,
    updatedAt: 1,
    cursor: { actIndex: 1, sentenceIndex: 1, updatedAt: 1 },
    pinnedQas: [],
    acts: [
      {
        id: "act-1",
        index: 0,
        title: "全球失衡",
        durationMinutes: 15,
        status: "ready",
        cards: [
          {
            id: "intro-card",
            kind: "thesis",
            title: "全球贸易失衡",
            thesis: "各国的净出口并不相同。",
            takeaway: "先看消费和进口需求。",
          },
        ],
        sentences: [
          { id: "intro", text: "我们从全球贸易失衡讲起。", cardId: "intro-card" },
          { id: "imports", text: "消费也会影响进口需求。", cardId: "intro-card" },
        ],
      },
      {
        id: "act-2",
        index: 1,
        title: "收入分配",
        durationMinutes: 15,
        status: "ready",
        cards: [
          {
            id: "distribution",
            kind: "thesis",
            title: "贸易失衡的国内根源",
            thesis: "收入分配影响国内消费。",
            takeaway: "从居民消费理解贸易失衡。",
            pages: [PAGE],
          },
        ],
        sentences: [
          { id: "lead", text: "下面来讲国内消费。", cardId: "distribution" },
          {
            id: "anchor",
            text: "收入向高储蓄群体集中会压低国内消费。",
            cardId: "distribution",
            page: PAGE,
            starred: false,
          },
        ],
      },
    ],
  };
}

type ControllerArgs = Parameters<typeof useAudiobookController>[0];

function controllerArgs(overrides: Partial<ControllerArgs> = {}): ControllerArgs {
  return {
    enabled: true,
    isEpub: true,
    bookId: BOOK_ID,
    bookTitle: BOOK_TITLE,
    onNavigatePage: mock((_page: number) => {}),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function mountController(initialProps = controllerArgs()) {
  return renderHook(useAudiobookController, { initialProps });
}

function mockPlayback() {
  const speak = mock<audiobook.SpeakSentence>((_text, _rate, signal) =>
    new Promise<void>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  );
  spyOn(audiobook, "createDefaultSpeakSentence").mockReturnValue(speak);
  return speak;
}

beforeEach(() => {
  resetCallHost();
  resetVoiceArbiter();
});

afterEach(() => {
  cleanup();
  resetCallHost();
  resetVoiceArbiter();
  mock.restore();
});

test.each([
  ["the experiment is off", { enabled: false }],
  ["the reader is on a PDF", { isEpub: false }],
  ["no book is open", { bookId: null }],
] as const)("does not expose or start a lecture when %s", async (_label, gate) => {
  const load = spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lectureFixture());
  const generate = spyOn(audiobook, "startAudiobookGeneration");
  setCallNarrating(true);

  const { result } = mountController(controllerArgs(gate));
  await act(async () => { await result.current.openLecture(FOCUS); });

  expect(result.current.deskConfig).toBeNull();
  expect(result.current.hasLecture).toBe(false);
  expect(result.current.stageProps).toMatchObject({ open: false, minimized: false, lecture: null });
  expect(load).not.toHaveBeenCalled();
  expect(generate).not.toHaveBeenCalled();
  expect(callExtra()).toBeNull();
  expect(callNarrating()).toBe(false);
});

test("loads a cached lecture, plays from the saved cursor, and releases it when the gate closes", async () => {
  const lecture = lectureFixture();
  const saved = deferred<audiobook.AudiobookLecture>();
  const load = spyOn(audiobook, "loadAudiobookLecture").mockReturnValue(saved.promise);
  const generate = spyOn(audiobook, "startAudiobookGeneration");
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const speak = mockPlayback();

  const args = controllerArgs();
  const { result, rerender } = mountController(args);

  await waitFor(() => expect(load).toHaveBeenCalledWith(BOOK_ID));
  expect(result.current.hasLecture).toBe(false);
  expect(result.current.deskConfig).toMatchObject({ enabled: true, isEpub: true });
  expect(callExtra()?.tools().map((tool) => tool.name)).toContain(audiobook.START_AUDIOBOOK_TOOL);

  await act(async () => { saved.resolve(lecture); });
  expect(result.current.hasLecture).toBe(true);
  expect(result.current.actIndex).toBe(1);
  expect(result.current.totalActs).toBe(2);
  expect(result.current.stageProps.lecture?.cursor).toEqual(lecture.cursor);
  expect(result.current.stageProps.open).toBe(false);

  await act(async () => { await result.current.deskConfig?.onStartLecture(FOCUS); });
  expect(result.current.stageProps).toMatchObject({ open: true, playing: true });
  expect(speak).toHaveBeenCalledWith(lecture.acts[1].sentences[1].text, 1, expect.any(AbortSignal));
  expect(callNarrating()).toBe(true);
  expect(generate).not.toHaveBeenCalled();

  act(() => result.current.stageProps.onMinimize());
  expect(result.current.stageProps.minimized).toBe(true);
  rerender({ ...args, enabled: false });

  expect(result.current.deskConfig).toBeNull();
  expect(result.current.hasLecture).toBe(false);
  expect(result.current.stageProps).toMatchObject({ open: false, minimized: false, playing: false });
  expect(speak.mock.calls[0]?.[2].aborted).toBe(true);
  expect(callExtra()).toBeNull();
  expect(callNarrating()).toBe(false);
});

test("starts playback when the first generated act is ready and preserves a manual pause", async () => {
  const ready = { ...lectureFixture(), cursor: { actIndex: 0, sentenceIndex: 0, updatedAt: 1 } };
  const outline: audiobook.AudiobookLecture = {
    ...ready,
    acts: ready.acts.map((current) => ({ ...current, status: "pending", cards: [], sentences: [] })),
  };
  const firstReady = { ...ready, acts: [ready.acts[0], outline.acts[1]] };
  const done = deferred<audiobook.AudiobookLecture>();
  const speak = mockPlayback();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(null);
  const saveCursor = spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const generate = spyOn(audiobook, "startAudiobookGeneration").mockImplementation((input) => {
    const initial = Promise.resolve().then(() => {
      input.onUpdate?.(outline);
      return outline;
    });
    return { initial, done: done.promise };
  });
  const { result } = mountController();

  await act(async () => { void result.current.openLecture(FOCUS); });
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({
    bookId: BOOK_ID,
    bookTitle: BOOK_TITLE,
    focusPrompt: FOCUS,
  }));
  expect(result.current.stageProps).toMatchObject({ open: true, generating: false, playing: false });
  expect(result.current.stageProps.lecture?.acts.map((item) => item.status)).toEqual(["pending", "pending"]);
  expect(speak).not.toHaveBeenCalled();

  const update = generate.mock.calls[0]?.[0].onUpdate;
  act(() => update?.(firstReady));
  expect(result.current.stageProps).toMatchObject({ generating: false, playing: true });
  expect(speak).toHaveBeenCalledTimes(1);

  act(() => update?.({
    ...firstReady,
    acts: [ready.acts[0], { ...outline.acts[1], status: "generating" }],
  }));
  expect(result.current.stageProps).toMatchObject({ generating: true, playing: true });

  act(() => result.current.stageProps.onPlayPause());
  expect(result.current.stageProps.playing).toBe(false);
  act(() => result.current.stageProps.onSeekSentence(0, 1));
  await waitFor(() => {
    expect(saveCursor).toHaveBeenCalledWith(BOOK_ID, expect.objectContaining({ actIndex: 0, sentenceIndex: 1 }));
  });
  await act(async () => {
    update?.(ready);
    done.resolve(ready);
  });

  expect(result.current.stageProps).toMatchObject({ generating: false, playing: false });
  expect(result.current.stageProps.lecture?.acts.map((item) => item.status)).toEqual(["ready", "ready"]);
  expect(result.current.stageProps.lecture?.cursor).toMatchObject({ actIndex: 0, sentenceIndex: 1 });
  expect(speak).toHaveBeenCalledTimes(1);
});

test("jumps to the page referenced by a citation and minimizes the stage", async () => {
  const onNavigatePage = mock((_page: number) => {});
  const args = controllerArgs({ onNavigatePage });
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lectureFixture());
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  mockPlayback();

  function Reader() {
    const controller = useAudiobookController(args);
    return (
      <>
        <button type="button" onClick={() => void controller.openLecture()} disabled={!controller.hasLecture}>
          Open lecture
        </button>
        <AudiobookStage {...controller.stageProps} />
      </>
    );
  }

  const view = render(<Reader />);
  await waitFor(() => expect((view.getByRole("button", { name: "Open lecture" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(view.getByRole("button", { name: "Open lecture" }));
  const citation = () => view.container.querySelector<HTMLButtonElement>(`[data-page-chip="${PAGE}"]`);
  await waitFor(() => expect(citation()).not.toBeNull());
  fireEvent.click(citation()!);

  expect(onNavigatePage.mock.calls).toEqual([[PAGE]]);
  expect(view.container.querySelector('[data-audiobook="stage"]')).toBeNull();
  expect(view.container.querySelector('[data-audiobook="mini-pill"]')).not.toBeNull();
});

test("immediately toggles a sentence star and persists both edits", async () => {
  const lecture = lectureFixture();
  const firstSave = deferred<audiobook.AudiobookLecture | null>();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const saveStar = spyOn(audiobook, "toggleSentenceStar")
    .mockResolvedValue(lectureFixture())
    .mockReturnValueOnce(firstSave.promise);
  mockPlayback();

  const { result } = mountController();
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });

  const starred = () => result.current.stageProps.lecture?.acts[1].sentences[1].starred;
  expect(starred()).toBe(false);
  act(() => { void result.current.stageProps.onToggleStar("act-2", "anchor"); });
  expect(starred()).toBe(true);
  expect(saveStar.mock.calls[0]?.slice(0, 3)).toEqual([BOOK_ID, "act-2", "anchor"]);

  await act(async () => {
    const saved = lectureFixture();
    saved.acts[1].sentences[1].starred = true;
    firstSave.resolve(saved);
  });
  await act(async () => result.current.stageProps.onToggleStar("act-2", "anchor"));
  expect(starred()).toBe(false);
  expect(saveStar.mock.calls[1]?.slice(0, 3)).toEqual([BOOK_ID, "act-2", "anchor"]);
});

test("interrupts playback, answers and pins a question, then resumes at the same sentence", async () => {
  const lecture = lectureFixture();
  const turns: audiobook.AudiobookQaTurn[] = [
    { role: "user", text: QUESTION, createdAt: 3 },
    { role: "ai", text: ANSWER, createdAt: 4 },
  ];
  const pin: audiobook.AudiobookPinnedQa = {
    id: "qa-1",
    actId: "act-2",
    sentenceId: "anchor",
    question: QUESTION,
    summary: "收入分配影响消费和净出口。",
    turns,
    createdAt: 5,
  };
  const answer = deferred<{ answer: string; turns: audiobook.AudiobookQaTurn[] }>();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const ask = spyOn(audiobook, "askAudiobookQuestion").mockReturnValue(answer.promise);
  const summarize = spyOn(audiobook, "summarizeQaForPin").mockResolvedValue(pin);
  const savedPin = deferred<audiobook.AudiobookLecture>();
  const append = spyOn(audiobook, "appendPinnedQa").mockReturnValue(savedPin.promise);
  const speak = mockPlayback();

  const { result } = mountController();
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });
  const interruptedSentence = lecture.acts[1].sentences[1];

  expect(result.current.stageProps.playing).toBe(true);
  act(() => result.current.stageProps.onOpenQa());
  expect(result.current.stageProps).toMatchObject({ playing: false, qaOpen: true, qaTurns: [] });
  expect(speak.mock.calls[0]?.[2].aborted).toBe(true);
  expect(callNarrating()).toBe(false);

  act(() => { void result.current.stageProps.onSubmitQa(QUESTION); });
  expect(result.current.stageProps.qaBusy).toBe(true);
  expect(ask).toHaveBeenCalledWith(expect.objectContaining({
    lecture: expect.objectContaining({ bookId: BOOK_ID }),
    act: expect.objectContaining({ id: "act-2" }),
    sentence: interruptedSentence,
    question: QUESTION,
  }));

  await act(async () => { answer.resolve({ answer: ANSWER, turns }); });
  expect(result.current.stageProps).toMatchObject({ qaBusy: false, qaOpen: true, qaTurns: turns, playing: false });
  expect(append).not.toHaveBeenCalled();

  await act(async () => { void result.current.stageProps.onResumeFromQa(); });
  expect(result.current.stageProps).toMatchObject({ qaOpen: true, playing: false });
  expect(summarize).toHaveBeenCalledWith(expect.objectContaining({
    actId: "act-2",
    sentenceId: "anchor",
    question: QUESTION,
    turns,
  }));
  expect(append.mock.calls[0]?.slice(0, 2)).toEqual([BOOK_ID, pin]);

  await act(async () => { savedPin.resolve({ ...lecture, pinnedQas: [pin] }); });
  expect(result.current.stageProps.lecture?.pinnedQas).toEqual([pin]);
  expect(result.current.stageProps).toMatchObject({ qaOpen: false, playing: true });
  expect(result.current.stageProps.lecture?.cursor).toMatchObject({ actIndex: 1, sentenceIndex: 1 });
  expect(speak.mock.calls[speak.mock.calls.length - 1]?.[0]).toBe(interruptedSentence.text);
  expect(callNarrating()).toBe(true);
});

test("hands-free voice utterances open Q&A on questions, control playback, and close when the model reads the reader as done", async () => {
  const lecture = lectureFixture();
  const turns: audiobook.AudiobookQaTurn[] = [
    { role: "user", text: QUESTION, createdAt: 3 },
    { role: "ai", text: ANSWER, createdAt: 4 },
  ];
  const pin: audiobook.AudiobookPinnedQa = {
    id: "qa-voice-1",
    actId: "act-2",
    sentenceId: "anchor",
    question: QUESTION,
    summary: "收入分配影响消费与净出口。",
    turns,
    createdAt: 5,
  };
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const ask = spyOn(audiobook, "askAudiobookQuestion")
    .mockResolvedValueOnce({ answer: ANSWER, turns })
    .mockResolvedValueOnce({ answer: "", turns, resume: true });
  spyOn(audiobook, "summarizeQaForPin").mockResolvedValue(pin);
  spyOn(audiobook, "appendPinnedQa").mockResolvedValue({ ...lecture, pinnedQas: [pin] });
  mockPlayback();

  const { result } = mountController();
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });

  expect(result.current.stageProps.micActive).toBe(true);

  // Backchannel does not open Q&A
  act(() => { result.current.stageProps.onVoiceUtterance?.("嗯嗯"); });
  expect(result.current.stageProps).toMatchObject({ qaOpen: false, playing: true });

  // Playback voice command adjusts rate directly without opening Q&A
  act(() => { result.current.stageProps.onVoiceUtterance?.("讲快点"); });
  expect(result.current.stageProps).toMatchObject({ qaOpen: false, rate: 1.2, playing: true });

  // Spoken question opens Q&A drawer automatically without clicking
  await act(async () => { result.current.stageProps.onVoiceUtterance?.(QUESTION); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(result.current.stageProps).toMatchObject({
    qaOpen: true,
    playing: false,
    qaTurns: turns,
  });

  // "OK，我懂了" goes to the model like any line; it answers that the reader is
  // done, so Q&A is pinned, collapsed, and the lecture resumes at the sentence.
  await act(async () => { result.current.stageProps.onVoiceUtterance?.("OK，我懂了"); });
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask.mock.calls[1]?.[0]).toMatchObject({ question: "OK，我懂了" });
  await waitFor(() => expect(result.current.stageProps.qaOpen).toBe(false));
  expect(result.current.stageProps).toMatchObject({
    qaOpen: false,
    playing: true,
  });
  expect(result.current.stageProps.lecture?.pinnedQas).toEqual([pin]);
  expect(result.current.stageProps.lecture?.cursor).toMatchObject({ actIndex: 1, sentenceIndex: 1 });
});

test("pauses active lecture playback when voiceArbiter is preempted by dictation", async () => {
  const lecture = lectureFixture();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  mockPlayback();

  const { result } = mountController();
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });
  expect(result.current.stageProps.playing).toBe(true);

  await waitFor(() => expect(voiceArbiter.current()).toEqual({ owner: "radio", mode: "playback" }));

  const dictation = await act(async () =>
    voiceArbiter.acquire({ owner: "dictation", mode: "dictation" }),
  );
  expect(dictation).not.toBeNull();
  expect(result.current.stageProps.playing).toBe(false);
  await act(async () => {
    await dictation!.release();
  });
});

test("typed and voice Q&A stream replies into speech and clear qaSpeaking when done", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  const finishSpeech = deferred<void>();
  const spoken: string[] = [];
  const speak = mock<audiobook.SpeakSentence>((text) => {
    spoken.push(text);
    if (spoken.length === 1) {
      return new Promise<void>(() => {});
    }
    return finishSpeech.promise;
  });
  spyOn(audiobook, "createDefaultSpeakSentence").mockReturnValue(speak);
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const ask = spyOn(audiobook, "askAudiobookQuestion").mockImplementation(async (input) => {
    input.onDelta?.("第一句回答已经生成。");
    return {
      answer: "第一句回答已经生成。第二句补充细节。",
      turns: [
        { role: "user", text: input.question, createdAt: 10 },
        { role: "ai", text: "第一句回答已经生成。第二句补充细节。", createdAt: 11 },
      ],
    };
  });

  const { result } = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });

  // Typed question also speaks aloud
  act(() => result.current.stageProps.onOpenQa());
  await act(async () => { await result.current.stageProps.onSubmitQa(QUESTION); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(result.current.stageProps.qaSpeaking).toBe(true);
  expect(callNarrating()).toBe(true);
  expect(spoken.slice(1)).toEqual(["第一句回答已经生成。"]);

  await act(async () => { finishSpeech.resolve(); });
  await waitFor(() => expect(result.current.stageProps.qaSpeaking).toBe(false));
  expect(callNarrating()).toBe(false);
  expect(onToast).not.toHaveBeenCalled();

  // Voice-triggered question with non-streaming reply also speaks aloud
  const voiceFinish = deferred<void>();
  speak.mockImplementation((text) => {
    spoken.push(text);
    return voiceFinish.promise;
  });
  ask.mockResolvedValueOnce({
    answer: ANSWER,
    turns: [
      { role: "user", text: "还有别的因素吗？", createdAt: 12 },
      { role: "ai", text: ANSWER, createdAt: 13 },
    ],
  });
  await act(async () => { result.current.stageProps.onVoiceUtterance?.("还有别的因素吗？"); });
  await waitFor(() => expect(spoken[spoken.length - 1]).toBe(ANSWER));
  expect(result.current.stageProps.qaSpeaking).toBe(true);
  await act(async () => { voiceFinish.resolve(); });
  await waitFor(() => expect(result.current.stageProps.qaSpeaking).toBe(false));
  expect(onToast).not.toHaveBeenCalled();
});

test("follow-up question and voiceArbiter preemption stop QA speech without error toast", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  const signals: AbortSignal[] = [];
  const speak = mock<audiobook.SpeakSentence>((_text, _rate, signal) => {
    signals.push(signal);
    return new Promise<void>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  spyOn(audiobook, "createDefaultSpeakSentence").mockReturnValue(speak);
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  spyOn(audiobook, "askAudiobookQuestion").mockImplementation(async (input) => ({
    answer: `回答：${input.question}`,
    turns: [
      { role: "user", text: input.question, createdAt: 20 },
      { role: "ai", text: `回答：${input.question}`, createdAt: 21 },
    ],
  }));

  const { result } = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });
  act(() => result.current.stageProps.onToggleMic?.());
  act(() => result.current.stageProps.onOpenQa());

  await act(async () => { await result.current.stageProps.onSubmitQa("第一个问题？"); });
  await waitFor(() => expect(signals.length).toBe(2));
  expect(result.current.stageProps.qaSpeaking).toBe(true);
  expect(result.current.stageProps.qaBusy).toBe(false);

  // Follow-up interrupts the first spoken reply cleanly
  await act(async () => { await result.current.stageProps.onSubmitQa("第二个问题？"); });
  expect(signals[1]?.aborted).toBe(true);
  await waitFor(() => expect(signals.length).toBe(3));
  expect(result.current.stageProps.qaSpeaking).toBe(true);

  await waitFor(() => expect(voiceArbiter.current()).toEqual({ owner: "radio", mode: "playback" }));
  const dictation = await act(async () =>
    voiceArbiter.acquire({ owner: "dictation", mode: "dictation" }),
  );
  expect(dictation).not.toBeNull();
  expect(signals[2]?.aborted).toBe(true);
  expect(result.current.stageProps.qaSpeaking).toBe(false);
  expect(onToast).not.toHaveBeenCalled();
  await act(async () => {
    await dictation!.release();
  });
});

test("player.interruptForQa hard-stops a soft-paused long-speech turn so QA speech events cannot error the player", async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const listeners = new Map<string, (ev: unknown) => void>();
  const bridge: LongSpeechBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (command === SPEAK_BEGIN) return 7 as T;
      if (command === SPEAK_PUSH_BATCH) return ((args?.texts as string[] | undefined)?.length ?? 0) as T;
      if (command === SPEAK_PAUSE) return true as T;
      return undefined as T;
    },
    async subscribe(_plugin, event, cb) {
      listeners.set(event, cb);
      return { async unregister() { listeners.delete(event); } };
    },
  };
  const player = new audiobook.AudiobookPlayer({
    lecture: lectureFixture(),
    useLongSpeech: true,
    longSpeechBridge: bridge,
    longSpeechClock: { now: () => 0 },
  });

  player.play();
  await waitFor(() => expect(calls.some((c) => c.command === SPEAK_CLOSE)).toBe(true));

  player.pause();
  await waitFor(() => expect(calls.some((c) => c.command === SPEAK_PAUSE)).toBe(true));
  expect(player.getSnapshot().status).toBe("paused");

  player.interruptForQa();
  await waitFor(() =>
    expect(calls.some((c) => c.command === SPEAK_STOP && c.args?.utterance === 7)).toBe(true),
  );

  // An unscoped failed event from the QA turn must be ignored by longSpeech now.
  listeners.get(SPEECH_EVENT)?.({ kind: "speaking", value: 0, reason: "failed" });
  expect(player.getSnapshot().status).toBe("paused");
  expect(player.getSnapshot().error).toBeNull();
  listeners.get(PLAYHEAD_EVENT)?.({ kind: "ended", utterance: 7, reason: "interrupted" });
  expect(player.getSnapshot().status).toBe("paused");
  player.dispose();
});

test("qaSpeaking stays false until the first non-empty delta and voice commands cancel open Q&A", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  const askDeferred = deferred<{ answer: string; turns: audiobook.AudiobookQaTurn[] }>();
  let emitDelta: ((delta: string) => void) | undefined;
  const finishSpeech = deferred<void>();
  const speak = mock<audiobook.SpeakSentence>((_text, _rate, signal) =>
    new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      void finishSpeech.promise.then(resolve);
    }),
  );
  spyOn(audiobook, "createDefaultSpeakSentence").mockReturnValue(speak);
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  spyOn(audiobook, "askAudiobookQuestion").mockImplementation((input) => {
    emitDelta = input.onDelta;
    return askDeferred.promise;
  });

  const { result } = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => { await result.current.openLecture(); });

  act(() => result.current.stageProps.onOpenQa());
  act(() => { void result.current.stageProps.onSubmitQa(QUESTION); });
  expect(result.current.stageProps.qaBusy).toBe(true);
  expect(result.current.stageProps.qaSpeaking).toBe(false);
  expect(callNarrating()).toBe(false);

  await act(async () => { emitDelta?.("   "); });
  expect(result.current.stageProps.qaSpeaking).toBe(false);

  await act(async () => { emitDelta?.("第一句开始。"); });
  await waitFor(() => expect(result.current.stageProps.qaSpeaking).toBe(true));
  expect(callNarrating()).toBe(true);

  act(() => { result.current.stageProps.onVoiceUtterance?.("上一幕"); });
  expect(result.current.stageProps.qaOpen).toBe(false);
  expect(result.current.stageProps.qaSpeaking).toBe(false);
  expect(result.current.stageProps.playing).toBe(true);
  expect(onToast).not.toHaveBeenCalled();

  askDeferred.resolve({ answer: ANSWER, turns: [] });
  finishSpeech.resolve();
});

test("skips QA speech without leaking or toasting when another owner holds voiceArbiter, and preempts duplexInput silently", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  const speak = mockPlayback();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  spyOn(audiobook, "askAudiobookQuestion").mockImplementation(async (input) => {
    input.onDelta?.("不该播放的回答。");
    return {
      answer: "不该播放的回答。",
      turns: [
        { role: "user", text: input.question, createdAt: 1 },
        { role: "ai", text: "不该播放的回答。", createdAt: 2 },
      ],
    };
  });

  // Case 1: micActive false while dictation holds voiceArbiter.
  const first = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(first.result.current.hasLecture).toBe(true));
  await act(async () => { await first.result.current.openLecture(); });
  act(() => first.result.current.stageProps.onToggleMic?.());
  act(() => first.result.current.stageProps.onOpenQa());

  const dictation = await act(async () =>
    voiceArbiter.acquire({ owner: "dictation", mode: "dictation" }),
  );
  const callsBeforeSubmit = speak.mock.calls.length;
  await act(async () => { await first.result.current.stageProps.onSubmitQa(QUESTION); });
  expect(speak.mock.calls.length).toBe(callsBeforeSubmit);
  expect(first.result.current.stageProps.qaSpeaking).toBe(false);
  expect(first.result.current.stageProps.qaTurns).toHaveLength(2);
  expect(onToast).not.toHaveBeenCalled();
  first.unmount();
  await act(async () => {
    await dictation!.release();
  });

  // Case 2: micActive true (native duplexInput) preempted by dictation stops silently without toast.
  let duplexRunning = false;
  let onDuplexState: ((running: boolean) => void) | undefined;
  spyOn(platform, "hasNativeSpeech").mockReturnValue(true);
  spyOn(voiceReadiness, "ensureReady").mockResolvedValue(true);
  spyOn(radioStation, "createDuplexInput").mockImplementation((options) => {
    onDuplexState = options.onStateChange;
    return {
      start: async () => {
        duplexRunning = true;
        options.onStateChange?.(true);
        return true;
      },
      stop: async () => {
        duplexRunning = false;
        options.onStateChange?.(false);
      },
      isRunning: () => duplexRunning,
    };
  });

  const second = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(second.result.current.hasLecture).toBe(true));
  await act(async () => { await second.result.current.openLecture(); });
  expect(duplexRunning).toBe(true);
  expect(second.result.current.stageProps.playing).toBe(true);

  const dictation2 = await act(async () =>
    voiceArbiter.acquire({ owner: "dictation", mode: "dictation" }),
  );
  act(() => {
    duplexRunning = false;
    onDuplexState?.(false);
  });
  expect(second.result.current.stageProps.playing).toBe(false);
  expect(onToast).not.toHaveBeenCalled();
  await act(async () => {
    await dictation2!.release();
  });
});

test("external interruption pauses audiobook and disables micActive without auto-restart storm", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  mockPlayback();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  spyOn(platform, "hasNativeSpeech").mockReturnValue(true);
  spyOn(voiceReadiness, "ensureReady").mockResolvedValue(true);

  let duplexRunning = false;
  let startCount = 0;
  let onDuplexState: ((running: boolean, reason?: "interrupted" | "lost" | "failed" | "opened" | "closed" | "released") => void) | undefined;
  spyOn(radioStation, "createDuplexInput").mockImplementation((options) => {
    onDuplexState = options.onStateChange;
    return {
      start: async () => {
        startCount += 1;
        duplexRunning = true;
        options.onStateChange?.(true, "opened");
        return true;
      },
      stop: async () => {
        duplexRunning = false;
        options.onStateChange?.(false, "closed");
      },
      isRunning: () => duplexRunning,
    };
  });

  const { result } = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  await act(async () => {
    await result.current.openLecture();
  });
  expect(startCount).toBe(1);
  expect(result.current.stageProps.micActive).toBe(true);
  expect(result.current.stageProps.playing).toBe(true);

  act(() => {
    duplexRunning = false;
    onDuplexState?.(false, "interrupted");
  });
  expect(result.current.stageProps.micActive).toBe(false);
  expect(result.current.stageProps.playing).toBe(false);

  // Subsequent visibilitychange / rerender must NOT auto-restart duplex listening.
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(startCount).toBe(1);
});

test("duplex startup error disables micActive and does not retry on emit, and active call blocks duplex start", async () => {
  const lecture = lectureFixture();
  const onToast = mock((_kind: "warn" | "error" | "info", _message: string) => {});
  mockPlayback();
  spyOn(audiobook, "loadAudiobookLecture").mockResolvedValue(lecture);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  spyOn(platform, "hasNativeSpeech").mockReturnValue(true);
  spyOn(voiceReadiness, "ensureReady").mockResolvedValue(true);

  let startCount = 0;
  let onDuplexState: ((running: boolean, reason?: "interrupted" | "lost" | "failed" | "opened" | "closed" | "released") => void) | undefined;
  let onDuplexError: ((error: Error) => void) | undefined;
  spyOn(radioStation, "createDuplexInput").mockImplementation((options) => {
    onDuplexState = options.onStateChange;
    onDuplexError = options.onError;
    return {
      start: async () => {
        startCount += 1;
        options.onStateChange?.(false, "failed");
        options.onError?.(new Error("Maximum number of recognizers reached"));
        return false;
      },
      stop: async () => {},
      isRunning: () => false,
    };
  });

  const first = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(first.result.current.hasLecture).toBe(true));
  await act(async () => {
    await first.result.current.openLecture();
  });
  expect(startCount).toBe(1);
  expect(first.result.current.stageProps.micActive).toBe(false);
  expect(onToast).toHaveBeenCalledTimes(1);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(startCount).toBe(1);
  first.unmount();

  // While a voice call holds voiceArbiter, opening audiobook must not start duplexInput.
  const callLease = await voiceArbiter.acquire({ owner: "call", mode: "duplex" });
  const beforeCall = startCount;
  const second = mountController(controllerArgs({ onToast }));
  await waitFor(() => expect(second.result.current.hasLecture).toBe(true));
  await act(async () => {
    await second.result.current.openLecture();
  });
  expect(startCount).toBe(beforeCall);
  expect(onDuplexState).toBeDefined();
  expect(onDuplexError).toBeDefined();
  await callLease!.release();
});

test("reloads a background-pregenerated Act 1 on openLecture and plays immediately while resuming Act 2", async () => {
  const base = lectureFixture();
  const pregenerated: audiobook.AudiobookLecture = {
    ...base,
    cursor: { actIndex: 0, sentenceIndex: 0, updatedAt: 2 },
    acts: [
      base.acts[0],
      { ...base.acts[1], status: "pending", cards: [], sentences: [] },
    ],
  };
  let callCount = 0;
  spyOn(audiobook, "loadAudiobookLecture").mockImplementation(async () => {
    callCount += 1;
    return callCount === 1 ? null : pregenerated;
  });
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);
  const done = deferred<audiobook.AudiobookLecture>();
  const generate = spyOn(audiobook, "startAudiobookGeneration").mockImplementation((input) => ({
    initial: Promise.resolve().then(() => {
      input.onUpdate?.(pregenerated);
      return pregenerated;
    }),
    done: done.promise,
  }));
  const speak = mockPlayback();

  const { result } = mountController();
  await waitFor(() => expect(callCount).toBe(1));
  expect(result.current.hasLecture).toBe(false);

  await act(async () => {
    void result.current.openLecture();
  });

  await waitFor(() => expect(callCount).toBe(2));
  expect(result.current.hasLecture).toBe(true);
  expect(result.current.stageProps).toMatchObject({ open: true, playing: true });
  expect(speak).toHaveBeenCalledWith(pregenerated.acts[0].sentences[0].text, 1, expect.any(AbortSignal));
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({
    bookId: BOOK_ID,
    resume: true,
  }));

  await act(async () => {
    done.resolve(pregenerated);
  });
});

test("dispatchPull reloads audiobook lecture while open session is idle and adopts newer copy when paused", async () => {
  const initial = lectureFixture();
  const newer: audiobook.AudiobookLecture = {
    ...initial,
    updatedAt: initial.updatedAt + 10,
    acts: initial.acts.map((act, idx) =>
      idx === 0 ? { ...act, title: "全球失衡（更新）" } : act,
    ),
  };
  let stored: audiobook.AudiobookLecture | null = null;
  spyOn(audiobook, "loadAudiobookLecture").mockImplementation(async () => stored);
  spyOn(audiobook, "updateAudiobookCursor").mockResolvedValue(null);

  const { result } = mountController();
  await waitFor(() => expect(result.current.hasLecture).toBe(false));

  stored = initial;
  await act(async () => {
    dispatchPull([audiobook.audiobookFile(BOOK_ID)]);
  });
  await waitFor(() => expect(result.current.hasLecture).toBe(true));
  expect(result.current.stageProps.lecture?.acts[0].title).toBe("全球失衡");

  stored = newer;
  await act(async () => {
    dispatchPull([audiobook.audiobookFile(BOOK_ID)]);
  });
  await waitFor(() => expect(result.current.stageProps.lecture?.acts[0].title).toBe("全球失衡（更新）"));
});
