// The lecture on a phone on a real DOM: immersed until a tap, no tap-to-seek,
// one bottom bar, the acts and board sheet, the board line, and the shell's
// back. Run: bun test.

import { afterEach, expect, test } from "bun:test";
import type { AudiobookLecture } from "../../../../../src/ui/components/audiobook/types";
import type { PhoneAudiobookStageProps } from "../../../../../src/ui/components/phone/audiobook/PhoneAudiobookStage";
import { AUDIOBOOK_TAP_HINT_KEY } from "../../../../../src/ui/components/phone/audiobook/phone-audiobook-chrome";
import { useDom } from "../../../../support/dom";

const { cleanup, fireEvent, render, act } = await useDom();
const { PhoneAudiobookStage } = await import(
  "../../../../../src/ui/components/phone/audiobook/PhoneAudiobookStage"
);

afterEach(cleanup);

function makeLecture(sentenceIndex = 0): AudiobookLecture {
  return {
    version: 1,
    bookId: "book",
    bookTitle: "Trade Wars",
    totalMinutes: 18,
    createdAt: 1,
    updatedAt: 1,
    cursor: { actIndex: 0, sentenceIndex, updatedAt: 1 },
    pinnedQas: [],
    acts: [
      {
        id: "act-1",
        index: 0,
        title: "Act one title",
        durationMinutes: 6,
        status: "ready",
        cards: [
          { id: "card-a", kind: "thesis", title: "First thesis", thesis: "T", takeaway: "K", pages: [14] },
          { id: "card-b", kind: "thesis", title: "Second thesis", thesis: "T2", takeaway: "K2", pages: [22] },
        ],
        sentences: [
          { id: "s-1", text: "Opening sentence.", cardId: "card-a" },
          { id: "s-2", text: "Starred sentence.", cardId: "card-a", starred: true },
          { id: "s-3", text: "New card sentence.", cardId: "card-b" },
        ],
      },
      {
        id: "act-2",
        index: 1,
        title: "Act two title",
        durationMinutes: 6,
        status: "ready",
        cards: [],
        sentences: [{ id: "s-2-1", text: "Second act.", cardId: "card-c" }],
      },
      { id: "act-3", index: 2, title: "Act three title", durationMinutes: 6, status: "pending", cards: [], sentences: [] },
    ],
  };
}

function makeProps(overrides: Partial<PhoneAudiobookStageProps> = {}): PhoneAudiobookStageProps {
  return {
    lecture: makeLecture(1),
    open: true,
    minimized: false,
    playing: true,
    rate: 1,
    micActive: true,
    qaOpen: false,
    qaTurns: [],
    qaBusy: false,
    generating: false,
    onClose: () => {},
    onMinimize: () => {},
    onExpand: () => {},
    onPlayPause: () => {},
    onSeekSentence: () => {},
    onSeekAct: () => {},
    onRateChange: () => {},
    onToggleStar: () => {},
    onJumpPage: () => {},
    onOpenQa: () => {},
    onSubmitQa: () => {},
    onResumeFromQa: () => {},
    onToggleMic: () => {},
    ...overrides,
  };
}

const stage = (root: ParentNode) => root.querySelector('[data-audiobook="stage"]')!;
const lectureArea = (root: ParentNode) => root.querySelector('[data-audiobook="phone-lecture"]')!;

test("opens immersed, and a tap on the lecture brings and puts away the bars", () => {
  const { container } = render(<PhoneAudiobookStage {...makeProps()} />);
  expect(stage(container).getAttribute("data-audiobook-form")).toBe("phone");
  expect(stage(container).getAttribute("data-chrome")).toBe("hidden");
  expect(container.querySelector('[data-audiobook-chrome="bottom"]')?.getAttribute("aria-hidden")).toBe("true");

  fireEvent.click(container.querySelector('[data-sentence-id="s-1"]')!);
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");

  fireEvent.click(lectureArea(container));
  expect(stage(container).getAttribute("data-chrome")).toBe("hidden");
});

test("a tap on a sentence never moves the lecture, and there is no star key", () => {
  const seeks: Array<[number, number]> = [];
  const stars: string[] = [];
  const { container } = render(
    <PhoneAudiobookStage
      {...makeProps({
        onSeekSentence: (a, s) => seeks.push([a, s]),
        onToggleStar: (_a, s) => stars.push(s),
      })}
    />,
  );
  expect(container.querySelector("[data-sentence-seek]")).toBeNull();
  expect(container.querySelector("[data-star-sentence]")).toBeNull();
  expect(container.querySelector('[data-starred-mark="s-2"]')).not.toBeNull();
  fireEvent.click(container.querySelector('[data-sentence-id="s-1"] span')!);
  expect(seeks).toEqual([]);
  expect(stars).toEqual([]);
});

test("paused, the bars stay up and a tap does not put them away", () => {
  const { container } = render(<PhoneAudiobookStage {...makeProps({ playing: false })} />);
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
  fireEvent.click(lectureArea(container));
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
});

test("a drag on the lecture puts the bars away", () => {
  const { container } = render(<PhoneAudiobookStage {...makeProps()} />);
  fireEvent.click(lectureArea(container));
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
  fireEvent.touchStart(lectureArea(container), { touches: [{ clientX: 100, clientY: 300 }] });
  fireEvent.touchMove(lectureArea(container), { touches: [{ clientX: 102, clientY: 260 }] });
  expect(stage(container).getAttribute("data-chrome")).toBe("hidden");
});

test("the bottom bar: rate cycles, play, ask, microphone", () => {
  const rates: number[] = [];
  const calls: string[] = [];
  const { container } = render(
    <PhoneAudiobookStage
      {...makeProps({
        rate: 1.2,
        onRateChange: (r) => rates.push(r),
        onPlayPause: () => calls.push("play"),
        onOpenQa: () => calls.push("ask"),
        onToggleMic: () => calls.push("mic"),
      })}
    />,
  );
  const bar = container.querySelector('[data-audiobook-chrome="bottom"]')!;
  expect(bar.querySelector('[data-audiobook-rate="1.2"]')?.textContent).toBe("1.2x");
  fireEvent.click(bar.querySelector('[data-audiobook-action="rate"]')!);
  fireEvent.click(bar.querySelector('[data-audiobook-action="play-pause"]')!);
  fireEvent.click(bar.querySelector('[data-audiobook-action="open-qa"]')!);
  fireEvent.click(bar.querySelector('[data-audiobook-action="toggle-mic"]')!);
  expect(rates).toEqual([1.5]);
  expect(calls).toEqual(["play", "ask", "mic"]);
  // Pressing play keeps the bars up rather than pulling them from under the finger.
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
});

test("the sheet lists the acts, moves to a ready one, and shows the board", () => {
  const seeks: number[] = [];
  const pages: number[] = [];
  const { container } = render(
    <PhoneAudiobookStage {...makeProps({ onSeekAct: (i) => seeks.push(i), onJumpPage: (p) => pages.push(p) })} />,
  );
  fireEvent.click(container.querySelector('[data-audiobook-action="open-sheet"]')!);
  const sheet = document.body.querySelector('[data-audiobook="phone-sheet"]')!;
  expect(sheet).not.toBeNull();
  const acts = sheet.querySelectorAll<HTMLButtonElement>("[data-audiobook-act]");
  expect(acts).toHaveLength(3);
  expect(acts[0].getAttribute("aria-current")).toBe("step");
  expect(acts[2].disabled).toBe(true);
  fireEvent.click(acts[1]);
  expect(seeks).toEqual([1]);
  expect(document.body.querySelector('[data-audiobook="phone-sheet"]')).toBeNull();

  fireEvent.click(container.querySelector('[data-audiobook-action="open-sheet"]')!);
  fireEvent.click(document.body.querySelector('[data-audiobook-sheet-tab="board"]')!);
  const board = document.body.querySelector('[data-audiobook="blackboard"]')!;
  expect(board.querySelector('[data-card-id="card-a"]')?.getAttribute("data-card-active")).toBe("true");
  fireEvent.click(board.querySelector('[data-page-chip="14"]')!);
  expect(pages).toEqual([14]);
});

test("reaching a new board card raises a line that opens the board", () => {
  const { container, rerender } = render(<PhoneAudiobookStage {...makeProps({ lecture: makeLecture(0) })} />);
  expect(container.querySelector('[data-audiobook-action="board-hint"]')).toBeNull();
  rerender(<PhoneAudiobookStage {...makeProps({ lecture: makeLecture(2) })} />);
  const hint = container.querySelector('[data-audiobook-action="board-hint"]')!;
  expect(hint.textContent).toContain("Second thesis");
  fireEvent.click(hint);
  // The open sheet holds the bars up under it.
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
  expect(document.body.querySelector('[data-audiobook-sheet-tab="board"]')?.getAttribute("aria-selected")).toBe("true");
});

test("the shell's back closes the sheet first, then goes back to the book", () => {
  let back: (() => void) | null = null;
  let minimized = 0;
  const props = makeProps({
    onBackChange: (dismiss) => {
      back = dismiss;
    },
    onMinimize: () => {
      minimized += 1;
    },
  });
  const { container, rerender } = render(<PhoneAudiobookStage {...props} />);
  expect(back).not.toBeNull();

  fireEvent.click(container.querySelector('[data-audiobook-action="open-sheet"]')!);
  expect(document.body.querySelector('[data-audiobook="phone-sheet"]')).not.toBeNull();
  act(() => back!());
  expect(document.body.querySelector('[data-audiobook="phone-sheet"]')).toBeNull();
  expect(minimized).toBe(0);

  act(() => back!());
  expect(minimized).toBe(1);

  rerender(<PhoneAudiobookStage {...props} minimized />);
  expect(back).toBeNull();
});

test("minimized it is the pill, and gone under the lesson", () => {
  const { container, rerender } = render(<PhoneAudiobookStage {...makeProps({ minimized: true })} />);
  expect(container.querySelector('[data-audiobook="stage"]')).toBeNull();
  expect(container.querySelector('[data-audiobook="mini-pill"]')).not.toBeNull();

  rerender(<PhoneAudiobookStage {...makeProps({ minimized: true, pillLifted: true })} />);
  expect(container.querySelector('[data-audiobook="mini-pill"]')).not.toBeNull();

  rerender(<PhoneAudiobookStage {...makeProps({ minimized: true, pillHidden: true })} />);
  expect(container.querySelector('[data-audiobook="mini-pill"]')).toBeNull();
});

test("a question in progress swaps the bottom bar for the question field", () => {
  const { container } = render(<PhoneAudiobookStage {...makeProps({ qaOpen: true })} />);
  expect(stage(container).getAttribute("data-chrome")).toBe("shown");
  expect(container.querySelector('[data-audiobook-chrome="bottom"]')).toBeNull();
  expect(container.querySelector('[data-audiobook="qa-drawer"]')).not.toBeNull();
  expect(container.querySelector("form input")).not.toBeNull();
  // No resume key and no phrase to say: a tap on the screen closes the question.
  expect(container.querySelector('[data-audiobook-action="resume-from-qa"]')).toBeNull();
  expect(container.textContent).not.toContain("OK");
  expect(container.textContent).toContain("tap the screen");
});

test("a tap on the lecture or the shell's back closes the question and the lecture goes on", () => {
  let resumed = 0;
  let minimized = 0;
  let back: (() => void) | null = null;
  const { container } = render(
    <PhoneAudiobookStage
      {...makeProps({
        qaOpen: true,
        onResumeFromQa: () => {
          resumed += 1;
        },
        onMinimize: () => {
          minimized += 1;
        },
        onBackChange: (dismiss) => {
          back = dismiss;
        },
      })}
    />,
  );
  fireEvent.click(lectureArea(container));
  expect(resumed).toBe(1);
  // A tap in the question field is typing, not closing.
  fireEvent.click(container.querySelector("form input")!);
  expect(resumed).toBe(1);

  act(() => back!());
  expect(resumed).toBe(2);
  expect(minimized).toBe(0);
});

test("the first lecture on a device says once that a tap brings the controls", () => {
  window.localStorage.removeItem(AUDIOBOOK_TAP_HINT_KEY);
  const first = render(<PhoneAudiobookStage {...makeProps()} />);
  expect(first.container.textContent).toContain("Tap the screen for acts and controls");
  expect(window.localStorage.getItem(AUDIOBOOK_TAP_HINT_KEY)).toBe("1");
});

test("loading and failure keep a way back", () => {
  let retried = false;
  const { container, rerender } = render(
    <PhoneAudiobookStage {...makeProps({ lecture: null, bookTitle: "Trade Wars", generating: true })} />,
  );
  expect(container.querySelector('[data-audiobook="stage-loading"]')).not.toBeNull();
  expect(container.querySelector('[data-audiobook-action="minimize"]')).not.toBeNull();
  rerender(
    <PhoneAudiobookStage
      {...makeProps({
        lecture: null,
        generating: false,
        error: "no provider",
        onRetry: () => {
          retried = true;
        },
      })}
    />,
  );
  fireEvent.click(container.querySelector('[data-audiobook-action="retry"]')!);
  expect(retried).toBe(true);
});
