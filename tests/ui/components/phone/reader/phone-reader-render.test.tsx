// The phone's reading screen on a real DOM (docs/70, docs/82), against a stub
// pane: the page text the desk prints, the bars a middle tap brings, the two
// sheets, and what a selection and a tapped mark offer. The pane itself is
// another file's; what is pinned here is the shell it is handed to. Run: bun test.

import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { useEffect } from "react";
import type { Annotation, ViewStats } from "../../../../../src/platform/app/reader-contract";
import type { Settings } from "../../../../../src/platform/app/settings";
import type { Thread, ThreadMessage } from "../../../../../src/platform/app/threads";
import * as events from "../../../../../src/platform/app/events";
import * as memory from "../../../../../src/memory";
import * as threads from "../../../../../src/platform/app/threads";
import * as annotations from "../../../../../src/platform/app/annotations";
import * as turn from "../../../../../src/reading/turn/turn";
import { callSettings, emptyReadingTurn, fakeBookTurns } from "../../../../support/use-call";
import { bookThreadIo } from "../../../../../src/reading/session/book-thread";
import type { LessonTopic } from "../../../../../src/ui/components/phone/lesson/use-book-lesson";
import type { FlowMarkSpec, FlowReaderPaneProps } from "../../../../../src/reading/epub/flow/flow-contract";
import {
  FLOW_DISPLAY_DEFAULT,
  FLOW_DISPLAY_KEY,
  type FlowDisplay,
} from "../../../../../src/reading/epub/flow/flow-display";
import type { PhoneBookIo } from "../../../../../src/reading/session/open-epub";
import { useDom } from "../../../../support/dom";

// The window first: the screen pulls in Radix, which pulls in react-dom, and
// react-dom decides once at evaluation whether it is in a browser (support/dom).
const { render, cleanup, fireEvent, act } = await useDom();
const { default: PhoneReader } = await import(
  "../../../../../src/ui/components/phone/reader/PhoneReader"
);

afterEach(cleanup);

const STATS: ViewStats = {
  pageIndex: 36,
  pageLabel: "37",
  printedLabel: "52",
  pagesCount: 385,
  canZoomIn: false,
  canZoomOut: false,
  canZoomReset: false,
  layout: "vertical",
};

const pages: number[] = [];
// Every display the pane has been handed, the one it mounted at included. The
// real pane turns a change into view.setDisplay; the shell's half is the prop.
const displays: FlowDisplay[] = [];
// Every quote the column was asked to mark, and how many times a pane mounted.
const highlights: [number, string][] = [];
let paneMounts = 0;
// Every tap handed on to the view, every mark it was asked to save, remove, go
// to or select.
const taps: [number, number][] = [];
const saved: FlowMarkSpec[] = [];
const removed: string[][] = [];
const wentTo: string[] = [];
// The props the pane was last rendered with, for a test that plays the pane.
let paneProps: FlowReaderPaneProps | null = null;

// What the reflow pane does as far as this screen is concerned: it comes up,
// reports where the reader is, and hands back a handle. Nothing of the real
// one is needed to know whether the shell around it is wired.
function StubPane(props: FlowReaderPaneProps) {
  paneProps = props;
  useEffect(() => {
    displays.push(props.display);
  }, [props.display]);
  useEffect(() => {
    paneMounts += 1;
    props.onView({
      goToCfi() {},
      goToHref() {},
      turnByTap(x, y) {
        taps.push([x, y]);
      },
      goToPage(pageIndex) {
        pages.push(pageIndex);
      },
      goToChapter(pageIndex) {
        pages.push(pageIndex);
      },
      highlightQuote: async (pageIndex, req) => {
        highlights.push([pageIndex, req.searchText]);
        return true;
      },
      clearQuoteHighlight() {},
      removeAnnotations(ids) {
        removed.push(ids);
      },
      goToAnnotation(id) {
        wentTo.push(id);
      },
      moveSelectionEnd() {},
      // What the real view does with a selection: a mark over its words, handed
      // back in the whole list the shell writes to disk.
      saveSelection(spec) {
        saved.push(spec);
        const mark = {
          id: `m${saved.length}`,
          type: spec.stroke,
          color: spec.color,
          text: "the words held",
          sortIndex: "00001|0000010",
          pageLabel: "37",
          position: { type: "FragmentSelector", conformsTo: "", value: "epubcfi(/6/4!/4/2,/1:0,/1:5)", pageIndex: 36 },
          ...(spec.aiThreadId ? { aiThreadId: spec.aiThreadId } : {}),
        } as unknown as Annotation;
        props.onSaveAnnotations([mark]);
        props.onSelection?.(null);
        return mark;
      },
      clearSelection() {},
      selectMark: () => true,
      setTool() {},
      setDisplay() {},
      topPassage: async () => null,
      destroy() {},
    });
    props.onInitialized();
    props.onChangeViewStats(STATS);
  }, []);
  return <div data-testid="pane">the book</div>;
}

const io: PhoneBookIo = {
  async readBook() {
    return new Uint8Array([1, 2, 3]);
  },
  async getViewState() {
    return null;
  },
  async prepare() {
    return {
      outline: [
        { title: "One: the machine", page: 2, level: 0 },
        { title: "Two: the tape", page: 40, level: 1 },
      ],
      recut: false,
    };
  },
  async loadAnnotations(): Promise<Annotation[]> {
    return [];
  },
  ensureFulltext: () => new Promise(() => {}),
  ensureFigures: () => new Promise(() => {}),
  clearFigureCache() {},
  seedReadingPosition() {},
  keepReadingPosition() {},
  release() {},
  async markOpened() {},
};

// The shell's one back, as the reader registers it (nav-stack.ts): what the
// lesson hands over while it is on screen, null when it is not.
let overlay: (() => void) | null = null;
const toasts: string[] = [];

// No topic unless a test asks for one: with a topic, leaving the book logs the
// call's end and starts distillation, both of which write to disk.
async function openReader(topic: LessonTopic | null = null, settings = {} as Settings) {
  const view = render(
    <PhoneReader
      Pane={StubPane}
      bookId="b1"
      name="A book"
      topicId="t1"
      path="/books/a.epub"
      topic={topic}
      settingsRef={{ current: settings }}
      pushToast={(_kind, message) => toasts.push(message)}
      onOverlayChange={(dismiss) => {
        overlay = dismiss;
      }}
      io={io}
      onBack={() => {}}
    />,
  );
  // The open sequence is asynchronous end to end; let it land before reading
  // anything off the screen.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return view;
}

test("the book comes up and the bar counts in the pages the desk counts in", async () => {
  const { getByTestId, container } = await openReader();
  expect(getByTestId("pane").textContent).toBe("the book");
  expect(container.textContent).toContain("37 / 385");
  expect(container.textContent).toContain("printed 52");
});

test("the bars are away while reading, and a tap in the middle brings them and puts them back", async () => {
  const { container, getByLabelText } = await openReader();
  const screen = container.querySelector("[data-chrome]");
  expect(screen?.getAttribute("data-chrome")).toBe("hidden");
  // No pen rack: marking starts from a hold on the words.
  expect(container.querySelector('button[aria-label^="Highlight"]')).toBeNull();
  expect((getByLabelText("Learn this book with AI") as HTMLButtonElement).disabled).toBe(false);
  await act(async () => {
    paneProps?.onMiddleTap?.();
  });
  expect(screen?.getAttribute("data-chrome")).toBe("shown");
  await act(async () => {
    paneProps?.onMiddleTap?.();
  });
  expect(screen?.getAttribute("data-chrome")).toBe("hidden");
});

test("a turn puts the bars away", async () => {
  const { container } = await openReader();
  await act(async () => {
    paneProps?.onChangeViewState({ pageIndex: 36, scale: "auto", scrollMode: 0, layout: "vertical", cfi: "a" });
    paneProps?.onMiddleTap?.();
  });
  expect(container.querySelector('[data-chrome="shown"]')).not.toBeNull();
  await act(async () => {
    paneProps?.onChangeViewState({ pageIndex: 37, scale: "auto", scrollMode: 0, layout: "vertical", cfi: "b" });
  });
  expect(container.querySelector('[data-chrome="hidden"]')).not.toBeNull();
});

// --- the lesson (docs/77) ---------------------------------------------------

// The book's thread, from its file (book-thread.ts): none yet, so one is made.
function bookThread(messages: ThreadMessage[]): Thread {
  return { id: "th1", annotationId: "", book: true, path: "b1", createdAt: 1, messages };
}

async function openLesson(
  messages: ThreadMessage[] = [],
  topic: LessonTopic | null = null,
  settings?: Settings,
) {
  spyOn(bookThreadIo, "loadThreads").mockResolvedValue({});
  spyOn(bookThreadIo, "getBookThread").mockReturnValue(bookThread(messages));
  const view = await openReader(topic, settings);
  await act(async () => {
    fireEvent.click(view.getByLabelText("Learn this book with AI"));
    await Promise.resolve();
    await Promise.resolve();
  });
  return view;
}

afterEach(() => {
  mock.restore();
  overlay = null;
  pages.length = 0;
  highlights.length = 0;
});

test("Learn puts the book's lesson over the reader, and the reader stays mounted under it", async () => {
  const mountsBefore = paneMounts;
  const { container, getByTestId } = await openLesson();
  const lesson = container.querySelector('[aria-label="Lesson"]');
  expect(lesson).not.toBeNull();
  // The empty lesson says what it is for, and that the text is still coming.
  expect(lesson?.querySelector("h1")?.textContent).toBe("A book");
  expect(lesson?.querySelector("textarea")?.getAttribute("placeholder")).toBe(
    "Ask me to teach you part of this book…",
  );
  expect(lesson?.textContent).toContain("Still reading through this book");
  // No dictation, no hang-up, no title row: the reader bar's back key, in Lumen's row, is the way out.
  expect(lesson?.querySelector('[aria-label="Close"]')).toBeNull();
  expect(lesson?.querySelector('[aria-label="Back to the page"]')).toBeNull();
  expect(container.querySelector('header[data-reader-chrome="top"] [aria-label="Back to the page"]')).not.toBeNull();
  // The column was not unmounted to make room.
  expect(getByTestId("pane")).not.toBeNull();
  expect(paneMounts).toBe(mountsBefore + 1);
  // And the shell's back is told to close it before it leaves the book.
  expect(overlay).not.toBeNull();
});

test("back from the lesson is the page, with the same column and the call left open", async () => {
  const mountsBefore = paneMounts;
  const { container, getByLabelText } = await openLesson();
  await act(async () => {
    fireEvent.click(getByLabelText("Back to the page"));
  });
  expect(container.querySelector('[aria-label="Lesson"]')).toBeNull();
  expect(paneMounts).toBe(mountsBefore + 1);
  expect(overlay).toBeNull();
  // Learn again goes straight back in: the call is still there, no file read.
  const reads = (bookThreadIo.loadThreads as unknown as { mock: { calls: unknown[] } }).mock.calls
    .length;
  await act(async () => {
    fireEvent.click(getByLabelText("Learn this book with AI"));
  });
  expect(container.querySelector('[aria-label="Lesson"]')).not.toBeNull();
  expect(
    (bookThreadIo.loadThreads as unknown as { mock: { calls: unknown[] } }).mock.calls.length,
  ).toBe(reads);
});

test("the shell's back closes the lesson rather than leaving the book", async () => {
  const { container } = await openLesson();
  await act(async () => {
    overlay?.();
  });
  expect(container.querySelector('[aria-label="Lesson"]')).toBeNull();
});

test("a reply finished while the reader was in the lesson leaves no dot on Learn", async () => {
  const { container, getByLabelText } = await openLesson([
    { role: "user", text: "Teach me chapter 1.", ts: 1 },
    { role: "ai", text: "Chapter I is one conversation.", ts: 2 },
  ]);
  await act(async () => {
    fireEvent.click(getByLabelText("Back to the page"));
  });
  expect(container.querySelector("[data-lesson-dot]")).toBeNull();
});

test("going back to the page does not end the lesson; leaving the book does", async () => {
  const logged = spyOn(events, "logEvent").mockImplementation(() => {});
  const distilled = spyOn(memory, "distillThread").mockResolvedValue(undefined as never);
  const { getByLabelText, unmount } = await openLesson([], { id: "t1", name: "Novels", files: [] });
  await act(async () => {
    fireEvent.click(getByLabelText("Back to the page"));
  });
  const ends = () => logged.mock.calls.filter((c) => c[1] === "call-end");
  expect(ends()).toEqual([]);
  unmount();
  expect(ends().map((c) => c[2])).toEqual([{ threadId: "th1", book: true }]);
  await act(async () => {
    await Promise.resolve();
  });
  expect(distilled).toHaveBeenCalledTimes(1);
});

// The turn waits on the book's text and figures before it is assembled, and
// the io above never finishes them. It also needs a provider (callSettings).
function bookTextResolved() {
  spyOn(io, "ensureFulltext").mockResolvedValue(null as never);
  spyOn(io, "ensureFigures").mockResolvedValue(null as never);
}

// A turn that fails: the lesson is sent a question, and the model call comes
// back with an error — with the lesson on screen, or after the reader went back
// to the page.
async function failTurn(view: Awaited<ReturnType<typeof openLesson>>, pageFirst: boolean, message = "503 overloaded") {
  const stored: ThreadMessage[] = [];
  spyOn(threads, "getThread").mockImplementation(
    () => ({ ...bookThread([]), messages: stored.slice() }) as Thread,
  );
  spyOn(threads, "appendMessage").mockImplementation((_b, _t, m) => void stored.push(m));
  spyOn(turn, "buildReadingTurn").mockResolvedValue(emptyReadingTurn());
  const book = fakeBookTurns();
  const box = view.container.querySelector('[aria-label="Lesson"] textarea') as HTMLTextAreaElement;
  await act(async () => {
    fireEvent.change(box, { target: { value: "Teach me chapter 1." } });
  });
  await act(async () => {
    fireEvent.click(view.getByLabelText("Send"));
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(book.turns).toHaveLength(1);
  if (pageFirst) {
    await act(async () => {
      fireEvent.click(view.getByLabelText("Back to the page"));
    });
  }
  toasts.length = 0;
  await act(async () => {
    book.last().end({ kind: "failed", rows: [], message });
    await new Promise((r) => setTimeout(r, 0));
  });
}

test("a turn that fails with the lesson on screen says so in the lesson, with no toast over the composer", async () => {
  bookTextResolved();
  const view = await openLesson([], null, callSettings);
  await failTurn(view, false);
  expect(toasts).toEqual([]);
  const lesson = view.container.querySelector('[aria-label="Lesson"]');
  expect(lesson?.textContent).toContain("Couldn't reach the model. 503 overloaded");
  expect([...(lesson?.querySelectorAll("button") ?? [])].some((b) => b.textContent === "Retry")).toBe(
    true,
  );
});

test("AI off shows its plain sentence in the lesson without Retry", async () => {
  bookTextResolved();
  const view = await openLesson([], null, callSettings);
  const sentence = "AI is turned off for this account.";
  await failTurn(view, false, `API key auth failed for provider anthropic-api: ${sentence}`);

  const lesson = view.container.querySelector('[aria-label="Lesson"]');
  expect(lesson?.querySelector(".text-destructive")?.textContent).toBe(sentence);
  expect(view.queryByRole("button", { name: "Retry" })).toBeNull();
  expect(toasts).toEqual([]);
});

test("a turn that fails with the reader on the page raises the toast and lights Learn", async () => {
  bookTextResolved();
  const view = await openLesson([], null, callSettings);
  await failTurn(view, true);
  expect(toasts).toEqual(["AI reply failed"]);
  expect(view.container.querySelector('[data-lesson-dot="unseen"]')).not.toBeNull();
});

test("a page citation closes the lesson and takes the column to the page", async () => {
  const { container } = await openLesson([
    { role: "user", text: "Where does Darcy snub her?", ts: 1 },
    { role: "ai", text: "On the page after the ball [p.14].", ts: 2 },
  ]);
  // The reply is markdown, rendered lazily.
  let chip: Element | null = null;
  for (let i = 0; i < 50 && !chip; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    chip = container.querySelector('[aria-label="Lesson"] a[href="#rp-page-14"]');
  }
  expect(chip).not.toBeNull();
  await act(async () => {
    fireEvent.click(chip as Element);
  });
  expect(container.querySelector('[aria-label="Lesson"]')).toBeNull();
  expect(pages).toEqual([13]);
});

test("the outline sheet lists the chapters and navigates by block", async () => {
  const { container, getByLabelText } = await openReader();
  await act(async () => {
    fireEvent.click(getByLabelText("Outline"));
  });
  // Portalled, so it is the document rather than the container that has it.
  const sheet = document.body.textContent ?? "";
  expect(sheet).toContain("One: the machine");
  expect(sheet).toContain("Two: the tape");
  const entry = [...document.body.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Two: the tape"),
  );
  await act(async () => {
    fireEvent.click(entry as Element);
  });
  // The outline counts pages 1-based; the view takes an index.
  expect(pages).toEqual([39]);
  // And the sheet puts itself away behind the reader it navigated.
  expect(container.textContent).toContain("37 / 385");
});

test("Done puts the outline sheet away", async () => {
  const { getByLabelText } = await openReader();
  await act(async () => {
    fireEvent.click(getByLabelText("Outline"));
  });
  expect(document.body.textContent).toContain("One: the machine");
  const done = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Done");
  await act(async () => {
    fireEvent.click(done as Element);
  });
  expect(document.body.textContent).not.toContain("One: the machine");
});

// --- the selection and the marks --------------------------------------------

function quietDisk() {
  spyOn(annotations, "saveAnnotations").mockImplementation(() => {});
  spyOn(annotations, "deleteAnnotations").mockImplementation(() => {});
}

async function select(view: Awaited<ReturnType<typeof openReader>>) {
  await act(async () => {
    paneProps?.onSelection?.({ rects: [{ left: 40, top: 300, width: 200, height: 20 }], text: "the words held" });
  });
  return view.getByRole("menu", { name: "Selection" });
}

test("a selection offers Highlight and Ask, and Highlight saves a yellow mark", async () => {
  quietDisk();
  saved.length = 0;
  const view = await openReader();
  const menu = await select(view);
  expect(view.container.querySelectorAll("[data-selection-handle]").length).toBe(2);
  const highlight = [...menu.querySelectorAll("button")].find((b) => b.textContent === "Highlight");
  await act(async () => {
    fireEvent.click(highlight as Element);
  });
  expect(saved).toEqual([{ stroke: "highlight", color: "#ffd400" }]);
  expect(view.queryByRole("menu", { name: "Selection" })).toBeNull();
});

async function askOnSelection() {
  quietDisk();
  saved.length = 0;
  removed.length = 0;
  spyOn(threads, "loadThreads").mockResolvedValue({});
  spyOn(threads, "getThread").mockReturnValue(undefined);
  const created = spyOn(threads, "createThread").mockImplementation(
    (bookId, annotationId, threadId) =>
      ({ id: threadId, annotationId, path: bookId, createdAt: 1, messages: [] }) as Thread,
  );
  spyOn(threads, "deleteThreadTree").mockReturnValue([]);
  const view = await openReader();
  const menu = await select(view);
  const ask = [...menu.querySelectorAll("button")].find((b) => b.textContent === "Ask");
  await act(async () => {
    fireEvent.click(ask as Element);
    await Promise.resolve();
    await Promise.resolve();
  });
  return { view, created };
}

test("Ask underlines the words and opens their conversation with the passage quoted", async () => {
  const { view, created } = await askOnSelection();
  expect(saved.length).toBe(1);
  expect(saved[0].stroke).toBe("underline");
  expect(typeof saved[0].aiThreadId).toBe("string");
  // The conversation is written down with the underline, anchored on it.
  expect(created).toHaveBeenCalledWith("b1", "m1", saved[0].aiThreadId);
  const lesson = view.container.querySelector('[aria-label="Lesson"]');
  expect(lesson?.querySelector("[data-lesson-quote]")?.textContent).toBe("the words held");
  expect(lesson?.querySelector("textarea")?.getAttribute("placeholder")).toBe("Ask about this passage");
});

test("closing an Ask with nothing asked takes the underline away again", async () => {
  const { view } = await askOnSelection();
  await act(async () => {
    fireEvent.click(view.getByLabelText("Back to the page"));
  });
  expect(view.container.querySelector('[aria-label="Lesson"]')).toBeNull();
  expect(removed).toEqual([["m1"]]);
});

async function openMarkPopup(annotation: Annotation, under?: Annotation) {
  const view = await openReader();
  await act(async () => {
    paneProps?.onSetAnnotationPopup({ rect: [100, 200, 160, 220], annotation, ...(under ? { under } : {}) });
  });
  return view;
}

test("a highlight offers Delete and Ask; a tap elsewhere only puts the popup away", async () => {
  taps.length = 0;
  const view = await openMarkPopup({ id: "h1", type: "highlight" } as Annotation);
  const menu = view.getByRole("menu", { name: "Highlight" });
  expect([...menu.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Delete", "Ask"]);
  await act(async () => {
    fireEvent.pointerUp(view.getByTestId("mark-popup-scrim"), { pointerId: 7, clientX: 20, clientY: 300 });
  });
  expect(view.queryByTestId("mark-popup-scrim")).toBeNull();
  expect(taps).toEqual([]);
});

test("an underline through a highlight names which one each Delete removes", async () => {
  const view = await openMarkPopup(
    { id: "u1", type: "underline", aiThreadId: "t9" } as Annotation,
    { id: "h1", type: "highlight" } as Annotation,
  );
  const menu = view.getByRole("menu", { name: "Conversation" });
  expect([...menu.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
    "Open",
    "Delete underline",
    "Delete highlight",
  ]);
});

test("the Marks tab lists the book's marks and goes to the one tapped", async () => {
  quietDisk();
  saved.length = 0;
  wentTo.length = 0;
  const view = await openReader();
  await select(view);
  const highlight = [...view.getByRole("menu", { name: "Selection" }).querySelectorAll("button")].find(
    (b) => b.textContent === "Highlight",
  );
  await act(async () => {
    fireEvent.click(highlight as Element);
  });
  await act(async () => {
    fireEvent.click(view.getByLabelText("Outline"));
  });
  const marksTab = [...document.body.querySelectorAll('[role="tab"]')].find((b) => b.textContent === "Marks");
  await act(async () => {
    fireEvent.click(marksTab as Element);
  });
  const row = document.body.querySelector('[aria-label="Highlight: the words held"]');
  expect(row?.textContent).toContain("One: the machine");
  await act(async () => {
    fireEvent.click(row as Element);
  });
  expect(wentTo).toEqual(["m1"]);
  // And the panel reopens on the tab last looked at.
  await act(async () => {
    fireEvent.click(view.getByLabelText("Outline"));
  });
  const selected = document.body.querySelector('[role="tab"][aria-selected="true"]');
  expect(selected?.textContent).toBe("Marks");
});

// --- the display sheet ----------------------------------------------------

test("the bottom bar is Outline, Display and Learn", async () => {
  const { container } = await openReader();
  const bar = container.querySelector('[data-reader-chrome="bottom"]');
  expect([...(bar?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("aria-label"))).toEqual([
    "Outline",
    "Display",
    "Learn this book with AI",
  ]);
});

test("the sheet's choices reach the pane and the slot on this device", async () => {
  localStorage.removeItem(FLOW_DISPLAY_KEY);
  displays.length = 0;
  const { container, getByLabelText } = await openReader();
  await act(async () => {
    fireEvent.click(getByLabelText("Display"));
  });
  const larger = document.body.querySelector('button[aria-label="Larger text"]');
  await act(async () => {
    fireEvent.click(larger as Element);
  });
  const dark = document.body.querySelector('button[aria-label="Dark"]');
  await act(async () => {
    fireEvent.click(dark as Element);
  });

  // Applied on the press, both of them, and nothing was confirmed.
  expect(displays.length).toBe(3);
  expect(displays[0]).toEqual(FLOW_DISPLAY_DEFAULT);
  expect(displays[1].fontPx).toBeGreaterThan(FLOW_DISPLAY_DEFAULT.fontPx);
  expect(displays[2].paper).toBe("dark");
  // The screen wears the paper, so the bar and the mark popup turn with it.
  expect(container.querySelector('[data-reader-paper="dark"]')).not.toBeNull();
  // And it is this device's, written where a relaunch will find it.
  expect(JSON.parse(localStorage.getItem(FLOW_DISPLAY_KEY) as string)).toEqual(displays[2]);
});

test("the sheet opens on Layout, with three stepped tracks that read as sliders", async () => {
  localStorage.removeItem(FLOW_DISPLAY_KEY);
  displays.length = 0;
  const { getByLabelText } = await openReader();
  await act(async () => {
    fireEvent.click(getByLabelText("Display"));
  });
  const tabs = [...document.body.querySelectorAll('[role="tab"]')];
  expect(tabs.map((tab) => [tab.textContent, tab.getAttribute("aria-selected")])).toEqual([
    ["Layout", "true"],
    ["More", "false"],
  ]);
  const sliders = [...document.body.querySelectorAll('[role="slider"]')];
  expect(
    sliders.map((s) => [
      s.getAttribute("aria-label"),
      s.getAttribute("aria-valuemax"),
      s.getAttribute("aria-valuenow"),
      s.getAttribute("aria-valuetext"),
    ]),
  ).toEqual([
    ["Size", "4", "2", "17px"],
    ["Line spacing", "2", "1", "Standard"],
    ["Margins", "1", "0", "Narrow"],
  ]);

  // The end icons step the ladder, one rung a press.
  const looser = document.body.querySelector('button[aria-label="Looser lines"]');
  await act(async () => {
    fireEvent.click(looser as Element);
  });
  expect(displays[displays.length - 1].lineHeight).toBe(1.85);
  expect(sliders[1].getAttribute("aria-valuetext")).toBe("Loose");
  localStorage.removeItem(FLOW_DISPLAY_KEY);
});

test("a book opens at the settings the reader left, not at the default", async () => {
  localStorage.setItem(
    FLOW_DISPLAY_KEY,
    JSON.stringify({ fontPx: 21, lineHeight: 1.4, padX: 36, paper: "green" }),
  );
  displays.length = 0;
  await openReader();
  // The pane was mounted with them: no 17px frame first, and nothing pushed in
  // after.
  // A slot written before the paged mode existed reads as the scrolled column.
  expect(displays).toEqual([{ fontPx: 21, lineHeight: 1.4, padX: 36, paper: "green", mode: "scroll" }]);
  localStorage.removeItem(FLOW_DISPLAY_KEY);
});
