// Opening a book, in order. Three things happen here and the order between them
// is the whole content of this file: what the book being left is owed, what the
// next one must have before it can be drawn, and what is started in the
// background and joined when it lands.
//
// It runs against ReaderShell rather than against App's state, so the sequence
// can be read and tested on its own — a book switch that abandons a stale
// extraction is a fact about this function, not about a component.

import { getViewState } from "../../platform/app/storage";
import { loadAnnotations } from "../../platform/app/annotations";
import { loadThreads } from "../../platform/app/threads";
import { pageMarks, type Annotation, type ViewState } from "../../platform/app/reader-contract";
import { formatOfBytes, type BookFormat } from "../../platform/app/library";
import type { Fulltext } from "../../fulltext";
import { ensureDocumentFulltext } from "../ingest/fulltext";
import { sweepDistillation } from "../../memory";
import { PAGINATION_VERSION, acquireEpub, ensurePagination, preparePagination } from "../epub";
import { epubFigures } from "../figures/epub";
import { clearFigureCache, ensureFigures, type FiguresIndex } from "../figures";
import { seedReadingPosition } from "../reading-position";
import type { ReadingLayout } from "../engine/layout-modes";
import { browserLayoutStore, readBookLayout } from "./layout-pref";
import type { ReaderShell } from "./shell";

// What opening a book reads and starts. An argument, so the sequence can be run
// on a fake filesystem; App passes nothing and gets the real one.
export interface BookOpenIo {
  getViewState(bookId: string): Promise<ViewState | null>;
  // Per-device reading layout (localStorage), never read from synced reading-state.json.
  getLayout?(bookId: string): ReadingLayout | null;
  loadAnnotations(bookId: string): Promise<Annotation[]>;
  loadThreads(bookId: string): Promise<unknown>;
  // `stale` says the book was just laid out again, so a cache counted in its
  // old page numbers is not a cache of this book any more.
  ensureFulltext(bookId: string, buffer: ArrayBuffer, format: BookFormat, stale: boolean): Promise<Fulltext>;
  ensureFigures(bookId: string, buffer: ArrayBuffer, format: BookFormat, stale: boolean): Promise<FiguresIndex>;
  preparePages?(
    bookId: string,
    buffer: ArrayBuffer,
    format: BookFormat,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ recut: boolean }>;
  clearFigureCache(): void;
  seedReadingPosition(bookId: string, state: ViewState | null): void;
  // What the book being left still owes (docs/02).
  sweepDistillation(trigger: "book-switch"): void;
}

export const bookOpenIo: BookOpenIo = {
  getViewState,
  getLayout: (bookId) => readBookLayout(browserLayoutStore(), bookId),
  loadAnnotations,
  loadThreads,
  // The full text is the ingest's function (reading/ingest/fulltext.ts): a link
  // pasted into the conversation is read by the AI through the same call, so a
  // supplement's pages are numbered here once and cited as they are read. The
  // figure index is still this file's — nothing outside the reader wants one.
  ensureFulltext: ensureDocumentFulltext,
  ensureFigures: (bookId, buffer, format, stale) =>
    format === "epub"
      ? ensureFigures(
          bookId,
          buffer,
          Date.now,
          async (b) => {
            // The same parsed book the full text and the reading pane read: an
            // EPUB is unzipped once per open, not once per consumer (book-cache.ts).
            const book = acquireEpub(bookId, b);
            return epubFigures(book, await ensurePagination(bookId, book));
          },
          (idx) => !stale && idx.paginationVersion === PAGINATION_VERSION,
        )
      : ensureFigures(bookId, buffer),
  // The pages of an EPUB are cut (or read back) before its marks are loaded, so
  // a book whose table was just replaced shows its marks on the new pages.
  preparePages: async (bookId, buffer, format, onProgress) => {
    if (format !== "epub") return { recut: false };
    const prepared = await preparePagination(bookId, acquireEpub(bookId, buffer), undefined, onProgress);
    return { recut: prepared.recut };
  },
  clearFigureCache,
  seedReadingPosition,
  sweepDistillation: (trigger) => void sweepDistillation(trigger),
};

// Reading layout for a book that has never chosen one: vertical continuous
// scroll on every surface (the correct PDF-reading default; a finger swipe
// scrolls, like Notability / PDF Expert). Paged horizontal flip stays available
// as an opt-in in the reader's More menu, off by default.
export const DEFAULT_LAYOUT = "vertical" as const;

/**
 * The status line while a book's pages are being cut. Same word the reader
 * says for a PDF, with the one number there is to show: a book is cut spine
 * document by spine document, so that is what the count is in.
 */
export function cuttingStatus(done: number, total: number): string {
  if (!(total > 1) || !(done > 0)) return "Rendering…";
  return `Rendering… ${Math.min(done, total)}/${total}`;
}

// The state the reader is mounted with: the synced reading position, paired
// with this device's own layout choice (defaulting to vertical continuous
// scroll). A synced `layout` from another device (e.g. paged flip on iPad) is
// ignored so it never traps a desktop trackpad in a horizontal strip.
export function openingViewState(
  saved: ViewState | null,
  page?: number,
  layout?: ReadingLayout | null,
): ViewState {
  const resolvedLayout = layout ?? DEFAULT_LAYOUT;
  const state = saved
    ? { ...saved, layout: resolvedLayout }
    : ({ pageIndex: 0, scale: "auto", scrollMode: 0, layout: resolvedLayout } as ViewState);
  if (page === undefined) return state;
  // The old EPUB fragment or PDF offset belongs to the resumed page.
  const { cfi: _cfi, pageX: _x, pageY: _y, ...rest } = state;
  return { ...rest, pageIndex: page - 1 };
}

/**
 * Open a document in the reader.
 *
 * Two modes, one sequence (docs/67 「辅助资料」). A session open is the reader
 * arriving at a book: the book being left is settled first, and the panels and
 * the conversation are re-pointed at the new one. A document switch is the
 * reader stepping between the book and one of its supplements *inside* the
 * session they are already in: the conversation, the prep run and the chapter
 * spine all belong to the book and go on as they are, and what changes is only
 * the bytes on screen and everything sliced off them.
 */
async function openDocument(
  shell: ReaderShell,
  doc: { bookId: string; docId: string; name: string; bytes: Uint8Array; page?: number },
  io: BookOpenIo,
  newSession: boolean,
): Promise<void> {
  const { bookId, docId, name, bytes } = doc;
  // The bytes say what the document is; nothing has to carry the format down
  // here alongside them, and a copy that arrived over sync before its registry
  // entry did is read the same way as one this device imported.
  const format = formatOfBytes(bytes);
  shell.showStatus("Rendering…");
  shell.closeAnnotationPopup();
  if (newSession) {
    // Leaving a book with a call open ends that conversation, same as closing
    // the reader. First thing in, while the refs the hangup reads still point at
    // the book being left.
    shell.captureHangup();
    // And a look at what the book being left still owes: a stretch of reading
    // with nothing said in it never reaches the hangup path at all.
    io.sweepDistillation("book-switch");
    shell.closeCall();
    shell.discardStagedImages();
  }
  shell.clearSelectedMark();
  shell.resetTool();
  // The reader is on screen before the book is, and says so. A PDF is mounted
  // in the same breath, so this wait never showed; an EPUB's pages are cut
  // first, and on a 71 MB book that is seven seconds of the shelf sitting
  // there with nothing happening on it (docs/64). The book being left is
  // settled by now, so this is the first moment the new name may go up.
  shell.showTitle(name);
  // The session's book, before anything that reads it. A document switch leaves
  // it exactly where it was — that is the whole of what "same session" means.
  if (newSession) shell.takeSession(bookId);

  // Every read here is optional: the book opens either way, and being told which
  // part of it could not be loaded beats being told the book could not be.
  let state: ViewState | null = null;
  try {
    state = await io.getViewState(docId);
  } catch (e) {
    console.error("failed to load the reading position", e);
    shell.pushToast("warn", "Saved reading position could not be loaded");
  }
  // The pages of an EPUB, before its marks: a mark's page number is read off
  // the table, and the table may be about to be replaced (docs/64).
  //
  // Whether it was is what the two extractions below are told. Both are sliced
  // page by page off the table, so a book laid out again on another sheet has
  // pages the cached ones are not a stale copy of — they are another book's.
  let recut = false;
  try {
    const prepared = await io.preparePages?.(
      docId,
      bytes.slice().buffer as ArrayBuffer,
      format,
      (done, total) => shell.showStatus(cuttingStatus(done, total)),
    );
    recut = prepared?.recut ?? false;
  } catch (e) {
    console.error("failed to lay the book's pages out", e);
  }
  let saved: Annotation[] = [];
  try {
    saved = await io.loadAnnotations(docId);
  } catch (e) {
    console.error("failed to load annotations", e);
    shell.pushToast("warn", "Saved annotations could not be loaded");
  }
  try {
    // A mark's conversation lives under the document it is drawn on, so a
    // supplement's threads are its own file (docs/67). The book-level thread is
    // read from the book's, by the top-bar button, wherever the reader stands.
    await io.loadThreads(docId);
  } catch (e) {
    console.error("failed to load threads", e);
    shell.pushToast("warn", "Saved AI conversations could not be loaded");
  }
  shell.showMarks(saved);

  shell.readerNotReady();
  // One copy of the book, shared by everything that reads it. pdf.js does detach
  // the buffer it is handed, but every consumer here already slices its own
  // before handing it over (fulltext/extract.ts, figures/store.ts,
  // figures/render.ts, EmbedPdfView's wireEngine), so a copy per consumer was
  // five 26 MB allocations at book-open where one does.
  const buffer = bytes.slice().buffer as ArrayBuffer;
  shell.takeDoc(docId, name, buffer);
  // Seed the persist base with the loaded state so the first write for this
  // document lands on the position it opened at.
  io.seedReadingPosition(docId, state);
  shell.restartDwell();

  if (newSession) {
    // Detach the previous book's prep panel (the pipeline itself keeps running in
    // the background as a module singleton). The spine is per book too. Prep for this
    // book re-attaches below only if it has been prepped before; starting a fresh
    // run is the trigger's (reading/session/use-prep-trigger.ts), not the open's.
    shell.resetPrep();
    shell.resetChapterSpine();
  }

  // Extract the full text and the figure index in the background so the AI can
  // see the book (M6, M9). Fire-and-forget: neither blocks rendering, and a book
  // switch while one is running throws its result away.
  shell.showFulltext(null, true);
  if (newSession) shell.keepBookFulltext(null, true);
  shell.showFigures([]);
  io.clearFigureCache();

  const figures = io.ensureFigures(docId, buffer, format, recut).catch((e) => {
    console.warn("failed to extract figures", e);
    return null;
  });
  shell.trackFigures(figures);
  void figures.then((idx) => {
    if (shell.currentDocId() !== docId) return; // stale: the user switched documents
    shell.showFigures(idx?.figures ?? []);
  });

  const fulltext = io.ensureFulltext(docId, buffer, format, recut).catch((e) => {
    console.warn("failed to extract fulltext", e);
    return null;
  });
  shell.trackFulltext(fulltext);
  void fulltext.then(async (ft) => {
    if (shell.currentDocId() !== docId) return; // stale: the user switched documents
    shell.showFulltext(ft, false);
    // The book's own text is kept past the next document switch: it is what the
    // Outline sidebar draws while a supplement is on screen.
    if (docId === bookId) shell.keepBookFulltext(ft, false);
    // Preparation is the book's, and a supplement is not it: what a supplement
    // has to say to the model is the third slice's (docs/67).
    if (ft && ft.status === "ok" && newSession) {
      await shell.resumePrep(bookId, name, ft);
      await shell.resumeChapterSpine(bookId, name, ft);
    }
  });

  // Mount the reader pane with the bytes. It calls back onView and onInitialized
  // once ready. It slices its own copy for PDFium and never detaches this one, so
  // it reads the shared buffer.
  // The engine gets the page-anchored half only. The other half was drawn on
  // the classroom's replies and has no page for EmbedPDF to put it on; the shell
  // keeps the whole set (showMarks above), which is what is written back.
  shell.mountReader({
    docId,
    name,
    format,
    buffer,
    annotations: pageMarks(saved),
    viewState: openingViewState(state, doc.page, io.getLayout?.(docId)),
  });
  shell.showTitle(name);
}

/** Open a book: a new reading session, with the book itself on screen. */
export function openBook(
  shell: ReaderShell,
  book: { bookId: string; name: string; bytes: Uint8Array; page?: number },
  io: BookOpenIo = bookOpenIo,
): Promise<void> {
  return openDocument(shell, { ...book, docId: book.bookId }, io, true);
}

/**
 * Step between the book and one of its supplements without leaving the session
 * (docs/67). The conversation stays open, the prep run and the chapter spine
 * stay attached to the book, and nothing is distilled — the reader has not
 * stopped reading.
 */
export function switchDocument(
  shell: ReaderShell,
  doc: { bookId: string; docId: string; name: string; bytes: Uint8Array },
  io: BookOpenIo = bookOpenIo,
): Promise<void> {
  return openDocument(shell, doc, io, false);
}
