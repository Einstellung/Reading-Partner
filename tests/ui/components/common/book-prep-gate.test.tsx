import { afterEach, expect, test } from "bun:test";
import type { Fulltext } from "../../../../src/fulltext/types";
import type { ChapterSpinePipeline, ChapterSpineSnapshot } from "../../../../src/reading/prep/chapters/pipeline";
import {
  createChapterSpineState,
  type ChapterSpineState,
  type SpineChapter,
} from "../../../../src/reading/prep/chapters/types";
import { createBookPrepService, type BookPrepDeps } from "../../../../src/reading/session/book-prep";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render, waitFor } = await useDom();
const { default: BookPrepGate } = await import(
  "../../../../src/ui/components/common/BookPrepGate"
);

afterEach(cleanup);

function makeChapter(index: number, status: SpineChapter["status"]): SpineChapter {
  return {
    id: `c${index}`,
    title: `Chapter ${index}`,
    startPage: index,
    endPage: index,
    status,
  } as unknown as SpineChapter;
}

function makeState(overrides: Partial<ChapterSpineState> = {}): ChapterSpineState {
  return {
    ...createChapterSpineState("b1", "Outlive", 1),
    ...overrides,
  };
}

function makeDeps(overrides: Partial<BookPrepDeps> = {}): BookPrepDeps {
  return {
    getFulltext: async () => ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "x" }], outline: [] } as unknown as Fulltext),
    ensureFulltext: async () => ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "x" }], outline: [] } as unknown as Fulltext),
    readLibraryBook: async () => new Uint8Array([1]),
    formatOfBytes: () => "epub",
    isPaper: () => false,
    hasPaperPrep: async () => false,
    loadSpineState: async () => null,
    peekSpinePipeline: () => null,
    getSpinePipeline: () => {
      throw new Error("no pipeline");
    },
    getFigures: async () => null,
    isDemo: () => false,
    shouldPrepareAudiobook: () => false,
    hasReadyAudiobookFirstAct: async () => false,
    prepareAudiobookFirstAct: async () => {},
    ...overrides,
  };
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes(label),
  );
}

test("BookPrepGate drives import confirmation, progress dismiss, failure retry, and ready toast", async () => {
  let snap: ChapterSpineSnapshot = { running: false, activity: null, state: null };
  const listeners = new Set<() => void>();
  const publish = (next: ChapterSpineSnapshot) => {
    snap = next;
    for (const fn of listeners) fn();
  };

  let attempt = 0;
  let resolveSecondRun!: () => void;
  const secondRunGate = new Promise<void>((r) => {
    resolveSecondRun = r;
  });

  const pipeline = {
    snapshot: () => snap,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async run() {},
    ensureStarted: () => false,
    async retryFailedAndResume() {
      attempt += 1;
      if (attempt === 1) {
        publish({
          running: false,
          activity: null,
          state: makeState({ planStatus: "failed", planError: "Offline error" }),
        });
        return;
      }
      publish({
        running: true,
        activity: null,
        state: makeState({
          planStatus: "done",
          chapters: [makeChapter(1, "running")],
        }),
      });
      await secondRunGate;
      publish({
        running: false,
        activity: null,
        state: makeState({
          planStatus: "done",
          overviewStatus: "done",
          chapters: [makeChapter(1, "done")],
        }),
      });
    },
  } as unknown as ChapterSpinePipeline;

  const service = createBookPrepService(
    makeDeps({
      getSpinePipeline: () => pipeline,
    }),
  );

  const toasts: string[] = [];
  render(<BookPrepGate service={service} onReadyToast={(msg) => toasts.push(msg)} />);

  await service.promptAfterImport("b1", "Outlive");
  await waitFor(() => {
    expect(document.body.textContent).toContain("Prepare “Outlive” in the background?");
  });

  fireEvent.click(findButton("Prepare now")!);
  await waitFor(() => {
    expect(document.body.textContent).toContain("Couldn't finish preparing “Outlive”");
    expect(document.body.textContent).toContain("Offline error");
  });

  fireEvent.click(findButton("Retry")!);
  await waitFor(() => {
    expect(document.body.textContent).toContain("Preparing “Outlive”");
    expect(document.body.textContent).toContain("Reading chapters (0 / 1)…");
  });

  fireEvent.click(findButton("Keep reading")!);
  await waitFor(() => {
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  resolveSecondRun();
  await waitFor(() => {
    expect(toasts).toEqual(["“Outlive” is ready for Lesson and Audiobook"]);
  });
});

test("BookPrepGate shows Audiobook Act 1 phase and waits to toast until Act 1 finishes", async () => {
  let snap: ChapterSpineSnapshot = { running: false, activity: null, state: null };
  const listeners = new Set<() => void>();
  const publish = (next: ChapterSpineSnapshot) => {
    snap = next;
    for (const fn of listeners) fn();
  };

  let resolveAct1!: () => void;
  const act1Gate = new Promise<void>((r) => {
    resolveAct1 = r;
  });

  const pipeline = {
    snapshot: () => snap,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async run() {},
    ensureStarted: () => false,
    async retryFailedAndResume() {
      publish({
        running: false,
        activity: null,
        state: makeState({
          planStatus: "done",
          overviewStatus: "done",
          chapters: [makeChapter(1, "done")],
        }),
      });
    },
  } as unknown as ChapterSpinePipeline;

  const service = createBookPrepService(
    makeDeps({
      getSpinePipeline: () => pipeline,
      shouldPrepareAudiobook: () => true,
      prepareAudiobookFirstAct: () => act1Gate,
    }),
  );

  const toasts: string[] = [];
  render(<BookPrepGate service={service} onReadyToast={(msg) => toasts.push(msg)} />);

  service.requestEntry("b1", "Outlive", "audiobook");
  await waitFor(() => {
    expect(document.body.textContent).toContain("Preparing Audiobook Act 1…");
  });
  expect(toasts).toEqual([]);

  resolveAct1();
  await waitFor(() => {
    expect(toasts).toEqual(["“Outlive” is ready for Lesson and Audiobook"]);
  });
});
