// Unified background book preparation service tests: readiness derivation,
// headless import confirmation + extraction, entry gating, failure modal,
// and checkpoint retry without re-running completed chapters. Run: bun test.

import { describe, expect, test } from "bun:test";
import type { Fulltext } from "../../../src/fulltext/types";
import type { ChapterSpinePipeline, ChapterSpineSnapshot } from "../../../src/reading/prep/chapters/pipeline";
import {
  createChapterSpineState,
  type ChapterSpineState,
  type SpineChapter,
} from "../../../src/reading/prep/chapters/types";
import {
  createBookPrepService,
  deriveBookPrepRecord,
  type BookPrepDeps,
} from "../../../src/reading/session/book-prep";

function makeChapter(index: number, status: SpineChapter["status"], error?: string): SpineChapter {
  return {
    id: `c${index}`,
    title: `Chapter ${index}`,
    startPage: index,
    endPage: index,
    status,
    ...(error ? { error } : {}),
  } as unknown as SpineChapter;
}

function makeState(overrides: Partial<ChapterSpineState> = {}): ChapterSpineState {
  return {
    ...createChapterSpineState("b1", "Outlive", 1),
    ...overrides,
  };
}

function makeSnap(running: boolean, state: ChapterSpineState | null): ChapterSpineSnapshot {
  return { running, activity: null, state };
}

function makeFakePipeline(initial: ChapterSpineSnapshot) {
  let snap = initial;
  const listeners = new Set<() => void>();
  let retryCalls = 0;
  let retryBehavior: (setSnap: (next: ChapterSpineSnapshot) => void) => Promise<void> = async () => {};

  const publish = (next: ChapterSpineSnapshot) => {
    snap = next;
    for (const fn of listeners) fn();
  };

  const pipeline = {
    snapshot: () => snap,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async run() {},
    ensureStarted() {
      return false;
    },
    async retryFailedAndResume() {
      retryCalls += 1;
      await retryBehavior(publish);
    },
  } as unknown as ChapterSpinePipeline;

  return {
    pipeline,
    getRetryCalls: () => retryCalls,
    setRetryBehavior(fn: (setSnap: (next: ChapterSpineSnapshot) => void) => Promise<void>) {
      retryBehavior = fn;
    },
  };
}

function makeDeps(overrides: Partial<BookPrepDeps> = {}): BookPrepDeps {
  return {
    getFulltext: async () => null,
    ensureFulltext: async () => ({ status: "ok", kind: "epub", pages: [], outline: [] } as unknown as Fulltext),
    readLibraryBook: async () => new Uint8Array([1, 2, 3]),
    formatOfBytes: () => "epub",
    isPaper: () => false,
    hasPaperPrep: async () => false,
    loadSpineState: async () => null,
    peekSpinePipeline: () => null,
    getSpinePipeline: () => {
      throw new Error("unexpected getSpinePipeline call");
    },
    getFigures: async () => null,
    isDemo: () => false,
    shouldPrepareAudiobook: () => false,
    hasReadyAudiobookFirstAct: async () => false,
    prepareAudiobookFirstAct: async () => {},
    ...overrides,
  };
}

describe("deriveBookPrepRecord", () => {
  test("maps idle, running phases, failed errors, and ready state", () => {
    expect(deriveBookPrepRecord("b1", "Outlive", null).status).toBe("idle");

    const running = deriveBookPrepRecord(
      "b1",
      "Outlive",
      makeSnap(
        true,
        makeState({
          planStatus: "done",
          chapters: [makeChapter(1, "done"), makeChapter(2, "running")],
        }),
      ),
    );
    expect(running.status).toBe("running");
    expect(running.phase).toBe("chapters");
    expect(running.doneChapters).toBe(1);
    expect(running.totalChapters).toBe(2);

    const failed = deriveBookPrepRecord(
      "b1",
      "Outlive",
      makeSnap(
        false,
        makeState({
          planStatus: "done",
          chapters: [makeChapter(1, "done"), makeChapter(2, "failed", "network timeout")],
        }),
      ),
    );
    expect(failed.status).toBe("failed");
    expect(failed.phase).toBe("failed");
    expect(failed.error).toBe("network timeout");

    const ready = deriveBookPrepRecord(
      "b1",
      "Outlive",
      makeSnap(
        false,
        makeState({
          planStatus: "done",
          overviewStatus: "done",
          chapters: [makeChapter(1, "done")],
        }),
      ),
    );
    expect(ready.status).toBe("ready");
    expect(ready.phase).toBe("done");

    const readyWithSkipped = deriveBookPrepRecord(
      "b1",
      "Outlive",
      makeSnap(
        false,
        makeState({
          planStatus: "done",
          overviewStatus: "done",
          chapters: [
            makeChapter(1, "skipped"),
            makeChapter(2, "done"),
            makeChapter(3, "skipped"),
          ],
        }),
      ),
    );
    expect(readyWithSkipped.status).toBe("ready");
    expect(readyWithSkipped.doneChapters).toBe(1);
    expect(readyWithSkipped.totalChapters).toBe(1);
  });
});

describe("BookPrepService", () => {
  test("prompts after import, extracts fulltext headlessly, prepares in background, and emits ready notice", async () => {
    let extracted = 0;
    const fake = makeFakePipeline(makeSnap(false, null));
    fake.setRetryBehavior(async (publish) => {
      publish(
        makeSnap(
          true,
          makeState({ planStatus: "done", chapters: [makeChapter(1, "running")] }),
        ),
      );
      publish(
        makeSnap(
          false,
          makeState({
            planStatus: "done",
            overviewStatus: "done",
            chapters: [makeChapter(1, "done")],
          }),
        ),
      );
    });

    const service = createBookPrepService(
      makeDeps({
        ensureFulltext: async () => {
          extracted += 1;
          return { status: "ok", kind: "epub", pages: [{ page: 1, text: "hi" }], outline: [] } as unknown as Fulltext;
        },
        getSpinePipeline: () => fake.pipeline,
      }),
    );

    await service.promptAfterImport("b1", "Outlive");
    expect(service.getSnapshot().modal).toEqual({
      kind: "import-prompt",
      bookId: "b1",
      bookTitle: "Outlive",
    });

    service.confirmImportPrompt();
    expect(service.getSnapshot().modal.kind).toBe("none");

    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));

    expect(extracted).toBe(1);
    expect(fake.getRetryCalls()).toBe(1);
    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getSnapshot().lastReadyNotice?.bookId).toBe("b1");
    expect(service.requestEntry("b1", "Outlive", "audiobook")).toBe(true);
  });

  test("gates unready books behind progress modal, shows failure modal, and resumes from checkpoint on retry", async () => {
    let attempt = 0;
    const fake = makeFakePipeline(makeSnap(false, null));
    fake.setRetryBehavior(async (publish) => {
      attempt += 1;
      if (attempt === 1) {
        publish(
          makeSnap(
            true,
            makeState({
              planStatus: "done",
              chapters: [makeChapter(1, "done"), makeChapter(2, "running")],
            }),
          ),
        );
        publish(
          makeSnap(
            false,
            makeState({
              planStatus: "done",
              chapters: [makeChapter(1, "done"), makeChapter(2, "failed", "502 bad gateway")],
            }),
          ),
        );
        return;
      }

      publish(
        makeSnap(
          true,
          makeState({
            planStatus: "done",
            chapters: [makeChapter(1, "done"), makeChapter(2, "running")],
          }),
        ),
      );
      publish(
        makeSnap(
          false,
          makeState({
            planStatus: "done",
            overviewStatus: "done",
            chapters: [makeChapter(1, "done"), makeChapter(2, "done")],
          }),
        ),
      );
    });

    const service = createBookPrepService(
      makeDeps({
        getFulltext: async () => ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "hi" }], outline: [] } as unknown as Fulltext),
        getSpinePipeline: () => fake.pipeline,
      }),
    );

    const allowedBefore = service.requestEntry("b1", "Outlive", "lesson");
    expect(allowedBefore).toBe(false);

    await new Promise((r) => setTimeout(r, 15));
    expect(service.getRecord("b1")?.status).toBe("failed");
    expect(service.getSnapshot().modal).toEqual({
      kind: "failed",
      bookId: "b1",
      bookTitle: "Outlive",
      error: "502 bad gateway",
    });

    service.retryFromModal();
    await new Promise((r) => setTimeout(r, 15));

    expect(fake.getRetryCalls()).toBe(2);
    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getSnapshot().modal.kind).toBe("none");
    expect(service.requestEntry("b1", "Outlive", "lesson")).toBe(true);
  });

  test("bypasses gating for papers and demo mode", async () => {
    const paperService = createBookPrepService(
      makeDeps({
        getFulltext: async () => ({ status: "ok", kind: "pdf", pages: [], outline: [] } as unknown as Fulltext),
        isPaper: () => true,
      }),
    );
    await paperService.hydrateBook("p1", "Paper");
    expect(paperService.getRecord("p1")?.isPaper).toBe(true);
    expect(paperService.requestEntry("p1", "Paper", "lesson")).toBe(true);

    const demoService = createBookPrepService(makeDeps({ isDemo: () => true }));
    expect(demoService.requestEntry("d1", "Demo", "audiobook")).toBe(true);
  });

  test("pre-generates Audiobook Act 1 before marking ready and emitting ready notice", async () => {
    let resolveAct1!: () => void;
    const act1Gate = new Promise<void>((r) => {
      resolveAct1 = r;
    });
    let act1Calls = 0;
    const fake = makeFakePipeline(makeSnap(false, null));
    fake.setRetryBehavior(async (publish) => {
      publish(
        makeSnap(
          true,
          makeState({ planStatus: "done", chapters: [makeChapter(1, "running")] }),
        ),
      );
      publish(
        makeSnap(
          false,
          makeState({
            planStatus: "done",
            overviewStatus: "done",
            chapters: [makeChapter(1, "done")],
          }),
        ),
      );
    });

    const service = createBookPrepService(
      makeDeps({
        getFulltext: async () =>
          ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "hi" }], outline: [] }) as unknown as Fulltext,
        getSpinePipeline: () => fake.pipeline,
        shouldPrepareAudiobook: (_id, ft) => ft?.kind === "epub",
        prepareAudiobookFirstAct: async () => {
          act1Calls += 1;
          await act1Gate;
        },
      }),
    );

    const run = service.startPreparation("b1", "Outlive");
    await new Promise((r) => setTimeout(r, 15));

    expect(act1Calls).toBe(1);
    expect(service.getRecord("b1")?.status).toBe("running");
    expect(service.getRecord("b1")?.phase).toBe("audiobook");
    expect(service.getSnapshot().lastReadyNotice).toBeNull();

    resolveAct1();
    await run;

    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getRecord("b1")?.phase).toBe("done");
    expect(service.getSnapshot().lastReadyNotice?.bookId).toBe("b1");
  });

  test("retries only Audiobook Act 1 after an Act 1 failure, reusing the finished spine", async () => {
    let act1Attempt = 0;
    let livePipeline: ChapterSpinePipeline | null = null;
    const fake = makeFakePipeline(makeSnap(false, null));
    fake.setRetryBehavior(async (publish) => {
      publish(
        makeSnap(
          false,
          makeState({
            planStatus: "done",
            overviewStatus: "done",
            chapters: [makeChapter(1, "done")],
          }),
        ),
      );
    });

    const service = createBookPrepService(
      makeDeps({
        getFulltext: async () =>
          ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "hi" }], outline: [] }) as unknown as Fulltext,
        peekSpinePipeline: () => livePipeline,
        getSpinePipeline: () => {
          livePipeline = fake.pipeline;
          return fake.pipeline;
        },
        shouldPrepareAudiobook: () => true,
        prepareAudiobookFirstAct: async () => {
          act1Attempt += 1;
          if (act1Attempt === 1) throw new Error("act1 timeout");
        },
      }),
    );

    await service.startPreparation("b1", "Outlive");
    expect(act1Attempt).toBe(1);
    expect(service.getRecord("b1")?.status).toBe("failed");
    expect(service.getSnapshot().modal).toEqual({
      kind: "failed",
      bookId: "b1",
      bookTitle: "Outlive",
      error: "act1 timeout",
    });

    service.retryFromModal();
    await new Promise((r) => setTimeout(r, 15));

    expect(act1Attempt).toBe(2);
    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getSnapshot().modal.kind).toBe("none");
    expect(service.getSnapshot().lastReadyNotice?.bookId).toBe("b1");
  });

  test("skips Audiobook Act 1 pre-generation when already ready or disabled", async () => {
    let act1Calls = 0;
    const fake = makeFakePipeline(
      makeSnap(
        false,
        makeState({
          planStatus: "done",
          overviewStatus: "done",
          chapters: [makeChapter(1, "done")],
        }),
      ),
    );
    const service = createBookPrepService(
      makeDeps({
        getFulltext: async () =>
          ({ status: "ok", kind: "epub", pages: [{ page: 1, text: "hi" }], outline: [] }) as unknown as Fulltext,
        getSpinePipeline: () => fake.pipeline,
        shouldPrepareAudiobook: () => true,
        hasReadyAudiobookFirstAct: async () => true,
        prepareAudiobookFirstAct: async () => {
          act1Calls += 1;
        },
      }),
    );

    await service.startPreparation("b1", "Outlive");
    expect(act1Calls).toBe(0);
    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getSnapshot().lastReadyNotice?.bookId).toBe("b1");
  });

  test("handlePulledPaths re-hydrates an idle book when prep state arrives over sync", async () => {
    let savedSpine: ReturnType<typeof makeState> | null = null;
    const service = createBookPrepService(
      makeDeps({
        loadSpineState: async () => savedSpine,
      }),
    );

    await service.hydrateBook("b1", "Outlive");
    expect(service.getRecord("b1")?.status).toBe("idle");

    savedSpine = makeState({
      planStatus: "done",
      overviewStatus: "done",
      chapters: [makeChapter(1, "done")],
    });
    service.handlePulledPaths(["prep-b1/chapters/state.json"]);
    await new Promise((r) => setTimeout(r, 15));

    expect(service.getRecord("b1")?.status).toBe("ready");
    expect(service.getRecord("b1")?.bookTitle).toBe("Outlive");
  });

  test("handlePulledPaths marks audiobook ready when audiobook JSON arrives over sync", async () => {
    let readyAudiobook = false;
    const service = createBookPrepService(
      makeDeps({
        hasReadyAudiobookFirstAct: async () => readyAudiobook,
      }),
    );

    await service.hydrateBook("b1", "Outlive");
    expect(service.getRecord("b1")?.status).toBe("idle");

    readyAudiobook = true;
    service.handlePulledPaths(["audiobook-b1.json"]);
    await new Promise((r) => setTimeout(r, 15));

    expect(service.requestEntry("b1", "Outlive", "audiobook")).toBe(true);
  });
});
