// Unified background book preparation service for Lesson and Audiobook.
// Tracks per-book readiness, runs fulltext extraction + ChapterSpinePipeline
// headlessly after import or explicit entry clicks, and drives modals/notices.

import { documentShape } from "../../fulltext";
import { ensureFulltext, getFulltext } from "../../fulltext/store";
import type { Fulltext } from "../../fulltext/types";
import { formatOfBytes, readLibraryBook, type BookFormat } from "../../platform/app/library";
import { experimentOn } from "../../platform/experiments/state";
import { registerPullRoute, type PullRoute } from "../../platform/sync/pull-routes";
import { errMsg } from "../../platform/std/errors";
import {
  audiobookBookIdOf,
  loadAudiobookLecture,
  prepareAudiobookFirstAct,
} from "../audiobook";
import { extractEpubFulltext } from "../epub/live";
import { isEpubFulltextFresh } from "../epub/fulltext";
import { getFigures } from "../figures";
import {
  getChapterSpinePipeline,
  peekChapterSpinePipeline,
  type ChapterSpineInputs,
} from "../prep/chapters/live";
import type { ChapterSpinePipeline, ChapterSpineSnapshot } from "../prep/chapters/pipeline";
import { loadChapterSpineState } from "../prep/chapters/store";
import { normalizeChapterSpineOnLoad } from "../prep/chapters/types";
import { hasPrepState } from "../prep/papers/live";

export type BookPrepStatus = "idle" | "extracting" | "running" | "ready" | "failed";

export type BookPrepPhase =
  | "idle"
  | "extracting"
  | "plan"
  | "chapters"
  | "overview"
  | "audiobook"
  | "done"
  | "failed";

export interface BookPrepRecord {
  readonly bookId: string;
  readonly bookTitle: string;
  readonly status: BookPrepStatus;
  readonly phase: BookPrepPhase;
  readonly doneChapters: number;
  readonly totalChapters: number;
  readonly error: string | null;
  readonly isPaper: boolean;
}

export type BookPrepEntryKind = "lesson" | "audiobook";

export type BookPrepModal =
  | { readonly kind: "none" }
  | { readonly kind: "import-prompt"; readonly bookId: string; readonly bookTitle: string }
  | {
      readonly kind: "progress";
      readonly bookId: string;
      readonly bookTitle: string;
      readonly entry: BookPrepEntryKind;
    }
  | {
      readonly kind: "failed";
      readonly bookId: string;
      readonly bookTitle: string;
      readonly error: string;
    };

export interface BookPrepReadyNotice {
  readonly id: number;
  readonly bookId: string;
  readonly bookTitle: string;
}

export interface BookPrepSnapshot {
  readonly records: Readonly<Record<string, BookPrepRecord>>;
  readonly modal: BookPrepModal;
  readonly lastReadyNotice: BookPrepReadyNotice | null;
}

export interface BookPrepDeps {
  getFulltext(bookId: string): Promise<Fulltext | null>;
  ensureFulltext(
    bookId: string,
    buffer: ArrayBuffer,
    format: BookFormat,
  ): Promise<Fulltext>;
  readLibraryBook(bookId: string): Promise<Uint8Array>;
  formatOfBytes(bytes: Uint8Array): BookFormat;
  isPaper(ft: Fulltext): boolean;
  hasPaperPrep(bookId: string): Promise<boolean>;
  loadSpineState: typeof loadChapterSpineState;
  peekSpinePipeline: typeof peekChapterSpinePipeline;
  getSpinePipeline(
    bookId: string,
    bookTitle: string,
    inputs: ChapterSpineInputs,
  ): ChapterSpinePipeline;
  getFigures(bookId: string): Promise<import("../figures").FiguresIndex | null>;
  isDemo(): boolean;
  shouldPrepareAudiobook(bookId: string, fulltext: Fulltext | null): boolean;
  hasReadyAudiobookFirstAct(bookId: string): Promise<boolean>;
  prepareAudiobookFirstAct(bookId: string, bookTitle: string): Promise<void>;
}

const defaultDeps: BookPrepDeps = {
  getFulltext,
  ensureFulltext: (bookId, buffer, format) =>
    ensureFulltext(
      bookId,
      buffer,
      format === "epub" ? (buf) => extractEpubFulltext(bookId, buf) : undefined,
      format === "epub" ? (ft) => isEpubFulltextFresh(ft) : undefined,
    ),
  readLibraryBook,
  formatOfBytes,
  isPaper: (ft) => documentShape(ft) === "paper",
  hasPaperPrep: hasPrepState,
  loadSpineState: loadChapterSpineState,
  peekSpinePipeline: peekChapterSpinePipeline,
  getSpinePipeline: getChapterSpinePipeline,
  getFigures,
  isDemo: () => import.meta.env?.VITE_DEMO === "1",
  shouldPrepareAudiobook: (_bookId, ft) =>
    experimentOn("audiobook") && ft?.kind === "epub",
  hasReadyAudiobookFirstAct: async (bookId) => {
    const lecture = await loadAudiobookLecture(bookId);
    return Boolean(lecture?.acts[0]?.status === "ready" && lecture.acts[0].sentences.length > 0);
  },
  prepareAudiobookFirstAct: async (bookId, bookTitle) => {
    await prepareAudiobookFirstAct({ bookId, bookTitle });
  },
};

/**
 * Derive a unified book readiness record from a `ChapterSpineSnapshot`.
 */
export function deriveBookPrepRecord(
  bookId: string,
  bookTitle: string,
  spineSnap: ChapterSpineSnapshot | null,
): BookPrepRecord {
  const s = spineSnap?.state ?? null;
  if (!s) {
    return {
      bookId,
      bookTitle,
      status: spineSnap?.running ? "running" : "idle",
      phase: spineSnap?.running ? "plan" : "idle",
      doneChapters: 0,
      totalChapters: 0,
      error: null,
      isPaper: false,
    };
  }

  const activeChapters = s.chapters.filter((c) => c.status !== "skipped");
  const totalChapters = activeChapters.length;
  const doneChapters = activeChapters.filter((c) => c.status === "done").length;
  const failedChapter = s.chapters.find((c) => c.status === "failed");
  const hasFailure =
    s.planStatus === "failed" || Boolean(failedChapter) || s.overviewStatus === "failed";
  const firstError =
    s.planError ?? failedChapter?.error ?? s.overviewError ?? null;

  if (spineSnap?.running) {
    const phase: BookPrepPhase =
      s.planStatus !== "done"
        ? "plan"
        : s.overviewStatus === "running"
          ? "overview"
          : "chapters";
    return {
      bookId,
      bookTitle,
      status: "running",
      phase,
      doneChapters,
      totalChapters,
      error: null,
      isPaper: false,
    };
  }

  if (hasFailure) {
    return {
      bookId,
      bookTitle,
      status: "failed",
      phase: "failed",
      doneChapters,
      totalChapters,
      error: firstError ?? "Book preparation failed.",
      isPaper: false,
    };
  }

  const allDone =
    s.planStatus === "done" &&
    (totalChapters === 0 ||
      (doneChapters === totalChapters &&
        (s.overviewStatus === "done" || s.overviewStatus === "stale")));

  if (allDone) {
    return {
      bookId,
      bookTitle,
      status: "ready",
      phase: "done",
      doneChapters,
      totalChapters,
      error: null,
      isPaper: false,
    };
  }

  return {
    bookId,
    bookTitle,
    status: "idle",
    phase: "idle",
    doneChapters,
    totalChapters,
    error: null,
    isPaper: false,
  };
}

export interface BookPrepService {
  getSnapshot(): BookPrepSnapshot;
  subscribe(listener: () => void): () => void;
  getRecord(bookId: string): BookPrepRecord | null;
  hydrateBook(bookId: string, bookTitle: string): Promise<void>;
  handlePulledPaths(paths: readonly string[]): void;
  promptAfterImport(bookId: string, bookTitle: string): Promise<void>;
  confirmImportPrompt(): void;
  dismissModal(): void;
  requestEntry(bookId: string, bookTitle: string, entry: BookPrepEntryKind): boolean;
  retryFromModal(): void;
  startPreparation(bookId: string, bookTitle: string): Promise<void>;
}

const PREP_DIR_PATH = /^prep-([^/]+)\//;

export function bookIdFromPrepOrAudiobookPath(path: string): string | null {
  const prep = PREP_DIR_PATH.exec(path);
  if (prep) return prep[1];
  return audiobookBookIdOf(path);
}

/**
 * Create an isolated `BookPrepService` instance for app-level or test use.
 */
export function createBookPrepService(
  overrides: Partial<BookPrepDeps> = {},
): BookPrepService {
  const deps: BookPrepDeps = { ...defaultDeps, ...overrides };
  const listeners = new Set<() => void>();
  const inFlight = new Map<string, Promise<void>>();
  const audiobookPending = new Set<string>();
  const audiobookReady = new Set<string>();
  const hydrated = new Set<string>();
  const pipelineUnsubs = new Map<string, () => void>();
  const byteCache = new Map<string, ArrayBuffer>();

  let noticeSeq = 0;
  let records: Record<string, BookPrepRecord> = {};
  let modal: BookPrepModal = { kind: "none" };
  let lastReadyNotice: BookPrepReadyNotice | null = null;
  let snapshot: BookPrepSnapshot = { records, modal, lastReadyNotice };

  function publish(): void {
    snapshot = { records, modal, lastReadyNotice };
    for (const listener of [...listeners]) listener();
  }

  function setRecord(next: BookPrepRecord): void {
    const prev = records[next.bookId];
    if (
      prev &&
      prev.bookTitle === next.bookTitle &&
      prev.status === next.status &&
      prev.phase === next.phase &&
      prev.doneChapters === next.doneChapters &&
      prev.totalChapters === next.totalChapters &&
      prev.error === next.error &&
      prev.isPaper === next.isPaper
    ) {
      return;
    }
    records = { ...records, [next.bookId]: next };
    publish();
  }

  function setModal(next: BookPrepModal): void {
    modal = next;
    publish();
  }

  function onRunSettled(next: BookPrepRecord): void {
    if (next.status === "ready") {
      noticeSeq += 1;
      lastReadyNotice = { id: noticeSeq, bookId: next.bookId, bookTitle: next.bookTitle };
      if (modal.kind === "progress" && modal.bookId === next.bookId) {
        modal = { kind: "none" };
      }
      publish();
      return;
    }

    if (next.status === "failed") {
      modal = {
        kind: "failed",
        bookId: next.bookId,
        bookTitle: next.bookTitle,
        error: next.error ?? "Book preparation failed.",
      };
      publish();
    }
  }

  function attachPipeline(
    bookId: string,
    bookTitle: string,
    pipeline: ChapterSpinePipeline,
  ): void {
    if (pipelineUnsubs.has(bookId)) return;
    let wasRunning = pipeline.snapshot().running;
    const sync = () => {
      const snap = pipeline.snapshot();
      const title = records[bookId]?.bookTitle || bookTitle;
      const derived = deriveBookPrepRecord(bookId, title, snap);
      if (derived.status === "ready" && audiobookPending.has(bookId)) {
        setRecord({ ...derived, status: "running", phase: "audiobook", error: null });
        wasRunning = snap.running;
        return;
      }
      if (derived.status === "failed") {
        audiobookPending.delete(bookId);
      }
      setRecord(derived);
      if (wasRunning && !snap.running) {
        onRunSettled(derived);
      }
      wasRunning = snap.running;
    };
    pipelineUnsubs.set(bookId, pipeline.subscribe(sync));
    sync();
  }

  async function ensureFulltextHeadless(bookId: string): Promise<Fulltext> {
    const cached = await deps.getFulltext(bookId);
    if (cached && (cached.kind !== "epub" || isEpubFulltextFresh(cached))) return cached;
    const bytes = await deps.readLibraryBook(bookId);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    byteCache.set(bookId, buffer);
    const format = deps.formatOfBytes(bytes);
    return deps.ensureFulltext(bookId, buffer, format);
  }

  async function hydrateBook(bookId: string, bookTitle: string): Promise<void> {
    if (!bookId || deps.isDemo()) return;
    const live = deps.peekSpinePipeline(bookId);
    if (live) {
      attachPipeline(bookId, bookTitle, live);
      return;
    }
    const existing = records[bookId];
    if (existing && (existing.status === "extracting" || existing.status === "running")) {
      return;
    }
    if (hydrated.has(bookId) && existing) {
      if (bookTitle && existing.bookTitle !== bookTitle) {
        setRecord({ ...existing, bookTitle });
      }
      return;
    }

    const [paperPrep, savedSpine, ft, readyAudiobook] = await Promise.all([
      deps.hasPaperPrep(bookId).catch(() => false),
      deps.loadSpineState(bookId).catch(() => null),
      deps.getFulltext(bookId).catch(() => null),
      deps.hasReadyAudiobookFirstAct(bookId).catch(() => false),
    ]);

    // Another call may have started live prep while disk checks were in flight.
    const liveNow = deps.peekSpinePipeline(bookId);
    if (liveNow) {
      attachPipeline(bookId, bookTitle, liveNow);
      return;
    }
    const currentNow = records[bookId];
    if (currentNow && (currentNow.status === "extracting" || currentNow.status === "running")) {
      return;
    }

    if (readyAudiobook) audiobookReady.add(bookId);
    else audiobookReady.delete(bookId);

    const dismissProgressIfReady = (status: BookPrepStatus) => {
      if (
        modal.kind === "progress" &&
        modal.bookId === bookId &&
        (status === "ready" || (modal.entry === "audiobook" && readyAudiobook))
      ) {
        setModal({ kind: "none" });
      }
    };

    hydrated.add(bookId);
    if (paperPrep || (ft?.status === "ok" && deps.isPaper(ft))) {
      setRecord({
        bookId,
        bookTitle,
        status: "ready",
        phase: "done",
        doneChapters: 0,
        totalChapters: 0,
        error: null,
        isPaper: true,
      });
      dismissProgressIfReady("ready");
      return;
    }

    if (savedSpine) {
      const normalized = normalizeChapterSpineOnLoad(savedSpine);
      const derived = deriveBookPrepRecord(bookId, bookTitle, {
        running: false,
        state: normalized,
        activity: null,
      });
      setRecord(derived);
      dismissProgressIfReady(derived.status);
      return;
    }

    setRecord({
      bookId,
      bookTitle,
      status: "idle",
      phase: "idle",
      doneChapters: 0,
      totalChapters: 0,
      error: null,
      isPaper: false,
    });
    dismissProgressIfReady("idle");
  }

  async function startPreparation(bookId: string, bookTitle: string): Promise<void> {
    if (!bookId || deps.isDemo()) return;
    const active = inFlight.get(bookId);
    if (active) return active;

    const task = (async () => {
      try {
        let pipeline = deps.peekSpinePipeline(bookId);
        let ft = await deps.getFulltext(bookId);
        if (ft && ft.kind === "epub" && !isEpubFulltextFresh(ft)) {
          ft = null;
        }

        if (!pipeline) {
          if (!ft) {
            setRecord({
              bookId,
              bookTitle,
              status: "extracting",
              phase: "extracting",
              doneChapters: 0,
              totalChapters: 0,
              error: null,
              isPaper: false,
            });
          }
          ft = ft ?? (await ensureFulltextHeadless(bookId));
          if (ft.status !== "ok") {
            const message = "This book has no readable text layer.";
            setRecord({
              bookId,
              bookTitle,
              status: "failed",
              phase: "failed",
              doneChapters: 0,
              totalChapters: 0,
              error: message,
              isPaper: false,
            });
            onRunSettled(records[bookId]!);
            return;
          }

          const paper = (await deps.hasPaperPrep(bookId).catch(() => false)) || deps.isPaper(ft);
          if (paper) {
            const readyRecord: BookPrepRecord = {
              bookId,
              bookTitle,
              status: "ready",
              phase: "done",
              doneChapters: 0,
              totalChapters: 0,
              error: null,
              isPaper: true,
            };
            setRecord(readyRecord);
            if (modal.kind === "progress" && modal.bookId === bookId) {
              setModal({ kind: "none" });
            }
            return;
          }

          const inputs: ChapterSpineInputs = {
            fulltext: ft,
            getBuffer: () => byteCache.get(bookId) ?? null,
            getFigures: async () => (await deps.getFigures(bookId).catch(() => null))?.figures ?? [],
            getEmphasisSignals: () => [],
            getChatThreads: async () => [],
          };

          pipeline = deps.getSpinePipeline(bookId, bookTitle, inputs);
        }

        const hasAudiobook = await deps.hasReadyAudiobookFirstAct(bookId).catch(() => false);
        if (hasAudiobook) audiobookReady.add(bookId);
        const needAudiobook = deps.shouldPrepareAudiobook(bookId, ft) && !hasAudiobook;
        if (needAudiobook) {
          audiobookPending.add(bookId);
        }

        const prevRecord = records[bookId];
        setRecord({
          ...(prevRecord ?? {
            bookId,
            bookTitle,
            doneChapters: 0,
            totalChapters: 0,
            isPaper: false,
          }),
          bookTitle,
          status: "running",
          phase:
            prevRecord?.phase === "chapters" || prevRecord?.phase === "audiobook"
              ? prevRecord.phase
              : "plan",
          error: null,
        });
        attachPipeline(bookId, bookTitle, pipeline);
        const startNoticeSeq = noticeSeq;
        await pipeline.retryFailedAndResume();

        const afterSpine = deriveBookPrepRecord(
          bookId,
          records[bookId]?.bookTitle || bookTitle,
          pipeline.snapshot(),
        );
        if (afterSpine.status !== "ready") {
          audiobookPending.delete(bookId);
          setRecord(afterSpine);
          if (afterSpine.status === "failed" && modal.kind !== "failed") {
            onRunSettled(afterSpine);
          }
          return;
        }

        if (needAudiobook) {
          setRecord({ ...afterSpine, status: "running", phase: "audiobook", error: null });
          await deps.prepareAudiobookFirstAct(bookId, afterSpine.bookTitle);
          audiobookReady.add(bookId);
          audiobookPending.delete(bookId);
        }

        setRecord(afterSpine);
        if (noticeSeq === startNoticeSeq) {
          onRunSettled(afterSpine);
        }
      } catch (err) {
        const message = errMsg(err);
        const failed: BookPrepRecord = {
          ...(records[bookId] ?? {
            bookId,
            bookTitle,
            doneChapters: 0,
            totalChapters: 0,
            isPaper: false,
          }),
          bookTitle,
          status: "failed",
          phase: "failed",
          error: message,
        };
        setRecord(failed);
        onRunSettled(failed);
      } finally {
        audiobookPending.delete(bookId);
        inFlight.delete(bookId);
      }
    })();

    inFlight.set(bookId, task);
    return task;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getRecord: (bookId) => records[bookId] ?? null,
    hydrateBook,
    handlePulledPaths(paths) {
      const bookIds = new Set<string>();
      for (const path of paths) {
        const id = bookIdFromPrepOrAudiobookPath(path);
        if (id) bookIds.add(id);
      }
      for (const bookId of bookIds) {
        hydrated.delete(bookId);
        const status = records[bookId]?.status;
        if (!inFlight.has(bookId) && status !== "running" && status !== "extracting") {
          void hydrateBook(bookId, records[bookId]?.bookTitle ?? "");
        }
      }
    },
    async promptAfterImport(bookId, bookTitle) {
      if (!bookId || deps.isDemo()) return;
      await hydrateBook(bookId, bookTitle);
      const rec = records[bookId];
      if (rec && (rec.status === "ready" || rec.status === "running" || rec.status === "extracting")) {
        return;
      }
      setModal({ kind: "import-prompt", bookId, bookTitle });
    },
    confirmImportPrompt() {
      if (modal.kind !== "import-prompt") return;
      const { bookId, bookTitle } = modal;
      setModal({ kind: "none" });
      void startPreparation(bookId, bookTitle);
    },
    dismissModal() {
      if (modal.kind === "none") return;
      setModal({ kind: "none" });
    },
    requestEntry(bookId, bookTitle, entry) {
      if (!bookId || deps.isDemo()) return true;
      const rec = records[bookId];
      if (
        rec?.status === "ready" ||
        rec?.isPaper ||
        (entry === "audiobook" && audiobookReady.has(bookId))
      ) {
        return true;
      }
      setModal({ kind: "progress", bookId, bookTitle, entry });
      if (!rec || rec.status === "idle" || rec.status === "failed") {
        void startPreparation(bookId, bookTitle);
      }
      return false;
    },
    retryFromModal() {
      if (modal.kind !== "failed") return;
      const { bookId, bookTitle } = modal;
      setModal({ kind: "progress", bookId, bookTitle, entry: "lesson" });
      void startPreparation(bookId, bookTitle);
    },
    startPreparation,
  };
}

export const bookPrep: BookPrepService = createBookPrepService();

export const BOOK_PREP_PULL_ROUTE: PullRoute = {
  id: "book-prep",
  matches: (path) => bookIdFromPrepOrAudiobookPath(path) !== null,
  onPulled: (paths) => {
    bookPrep.handlePulledPaths(paths);
  },
};

registerPullRoute(BOOK_PREP_PULL_ROUTE);
