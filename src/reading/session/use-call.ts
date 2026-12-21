// The conversation with the AI about the book (docs/03), lifted out of App: the
// open call, the turns running on its threads, the images staged for its next
// send, and every way in and out of it. It renders nothing — the shell calls it
// and hands what it returns to CallBubble / CallView.
//
// Everything book-specific comes from the shell's refs rather than from props,
// the same way usePrep and useChapterSpine take theirs: the open book's id, marks,
// text, figures and bytes are read at call time, so every callback here keeps a
// stable identity and a streaming reply never re-renders the reader.
//
// Two shapes stay the shell's, and are parameters here: a chat row, which the
// render layer's parts protocol owns, and a staged image, which is a loading
// placeholder or a ready preview. The session reads only what it wrote itself,
// so it is handed the constructors rather than the types.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { TurnDictationAudio } from "../../legion/durable/extension";
import { toolLabel } from "../../legion/durable/tool-result";
import type { CompressedImage } from "../../ai/image-utils";
import { logEvent } from "../../platform/app/events";
import type { Annotation } from "../../platform/app/reader-contract";
import { toReasoning, type Settings } from "../../platform/app/settings";
import {
  appendMessage,
  correctThreadDictation,
  createAsideThread,
  deleteThreadTree,
  getThread,
  newThreadMessageId,
  onThreadMessage,
  patchThreadMessage,
  setThreadFocusChapter,
  type AsideAnchor,
  type PersistedCardPayload,
  type ReadingHere,
  type Thread,
  type ThreadMessage,
} from "../../platform/app/threads";
import { deleteThreadImages, readThreadImages, saveThreadImages } from "../../platform/app/thread-images";
import { asideReceipt, asideReturn, type AsideReturn } from "../aside";
import { hostMarkIds } from "../chat-marks";
import { markExcerpt, reopenCall } from "../turn/reopen";
import type { Fulltext } from "../../fulltext";
import { distillThread, type DistillAnnotation } from "../../memory";
import { callReducer, type CallRow, type CallState, type CallView } from "../turn/call-state";
import { annotationPage } from "../context";
import { chapterByNumber, type TableChapter } from "../chapters";
import { loadChapterTable } from "../lecture";
import type { FiguresIndex } from "../figures";
import { readingTurns, type LiveTurn } from "../turn/live-turns";
import {
  afterStall,
  driveBookTurn,
  resumedBookTurn,
  type BookTurnEnd,
  type DrivenBookTurn,
  type ResumedBookTurn,
} from "../turn/book-turn-rows";
import { splitAssembled, type BookOrigin } from "../turn/durable-book";
import { readingDurable, setBookWatching } from "../turn/durable-runtime";
import { boxUnseenTurn, setOpenCallPeek, watching } from "../turn/turn-box";
import { arrivedMessage, createOwnAppends } from "../turn/thread-arrivals";
import { deferHangup } from "./hangup";
import { threadHome, type ThreadOwner } from "./documents";
import { createPendingImages, type StagedImage } from "../turn/pending-images";
import { gateSteers } from "../turn/steer-gate";
import type { PrepPipeline } from "../prep/papers/pipeline";
import type { BookAudiobookConfig } from "../desk";
import {
  backgroundFailureToast,
  buildReadingTurn,
  turnFailureView,
  type ReadingTurnContext,
  type TurnFailure,
} from "../turn/turn";
import { UNANSWERED_TEXT, unansweredLine } from "../turn/unanswered";
import { applyRowChange } from "../../ai/turn-view/turn-rows";
import { stallWatches } from "../../legion/durable/stall";

// A ref the shell owns and this hook only reads.
type HostRef<T> = { readonly current: T };

/** What a turn that never got started says: assembled, opened and begun, nothing came back. */
export const START_STALL_MESSAGE = "the turn did not start";

// The start of a turn on the stall watch's clock (legion/durable/stall.ts):
// nothing beats it, so it fires once the window passes, or once the app comes
// back after a long absence with the start still not through.
function watchStart(onStall: () => void): { stop(): void } {
  const watch = stallWatches().watch({ onStall });
  return { stop: () => watch.stop() };
}

// A line into a running durable turn. It stays among the entry's unsent lines
// until a run takes it; one no run takes is filed when the turn ends.
function steerIn<M extends CallRow>(live: LiveTurn<M>, row: M): void {
  void live.durable?.steer(row.text, row.ts).then(
    (taken) => {
      if (taken) live.unsent = (live.unsent ?? []).filter((u) => u !== row);
    },
    () => {},
  );
}

// What the composer renders with no call open. A constant, so hanging up twice
// does not hand React a second empty array.
const NO_IMAGES: never[] = [];

// How the shell builds the two shapes it owns. Each is one line there; the
// session never inspects either, it only puts them where they go.
export interface CallShapes<M extends CallRow, I extends StagedImage> {
  // Stored rows in display form. Image bytes are loaded separately, and stored
  // card parts come back as render parts.
  toDisplay(stored: ThreadMessage[]): M[];
  // A row the session wrote itself, widened to the surface's row type.
  newRow(row: CallRow): M;
  // How many images one conversation may stage, and what to say when a paste
  // goes over — the wording is UI copy.
  maxImages: number;
  imageLimitHint: string;
  // A staged image before and after its compression finishes.
  loadingImage(id: string): I;
  readyImage(id: string, image: CompressedImage): I;
  // The staged list as the send needs it, and null while any of them is still
  // compressing — the composer disables the button then too.
  sendableImages(staged: I[]): CompressedImage[] | null;
  // The card channel. A card *part* belongs to the render layer's protocol
  // (ui/components/chat/chatParts), which this layer may not import, so the
  // shell supplies the operation and the session decides when it happens — the
  // same split as newRow/toDisplay above. Absent on a surface with no cards.
  cards?: {
    // A fresh, process-unique card id.
    id(prefix: string): string;
  };
}

export interface CallHost<M extends CallRow, I extends StagedImage> extends CallShapes<M, I> {
  // The session's book, and the document on screen inside it — the book
  // itself or one of its supplements (reading/session/documents.ts). Null
  // in the library. Re-read after every await.
  bookIdRef: HostRef<string | null>;
  docIdRef: HostRef<string | null>;
  ctxRef: HostRef<ReadingTurnContext>;
  settingsRef: HostRef<Settings>;
  annsRef: HostRef<Map<string, Annotation>>;
  currentFulltextRef: HostRef<Promise<Fulltext | null> | null>;
  currentFiguresRef: HostRef<Promise<FiguresIndex | null> | null>;
  bufferRef: HostRef<ArrayBuffer | null>;
  audiobookRef?: HostRef<BookAudiobookConfig | null>;
  // The lesson-prep pipeline, read live: a tool invoked mid-turn sees the
  // pipeline the reader is on now.
  pipelineRef: HostRef<PrepPipeline | null>;
  pushToast(kind: "warn" | "error", message: string): void;
  // A failed turn in a conversation the reader has on screen (view chat-main)
  // is told by its row and Retry alone, with no toast: the phone lesson, whose
  // toast would sit over the composer. Unset, the toast goes up as well.
  failureInline?: boolean;
  // The open book's marks as distillation's silent-marks input (docs/02).
  distillAnnotations(): DistillAnnotation[];
  // A link the model ingested became a supplement of the book: the Outline's
  // list is stale until the shell reads it again (docs/67).
  onSupplement?(): void;
  // A supplement is about to be deleted (remove_supplement). The reader may be
  // looking at it; the shell puts them back in the book.
  onSupplementGone?(hash: string): void;
  // The book's supplements, read live: the model is told what it may cite and
  // which of them the reader is looking at.
  supplementsRef: HostRef<readonly { hash: string; title: string }[]>;
  // Deleting a conversation takes its anchoring AI-pen mark with it, through the
  // shell's one deletion path so the file, the map and sync stay in agreement.
  removeMark(annotationId: string): void;
  // The watch on a turn's start, from assembling it to its first view: fired,
  // the turn is shown as failed with Retry instead of "Thinking" for good. The
  // stall watch's window unless a test hands in its own.
  startWatch?(onStall: () => void): { stop(): void };
}

// What a reader's line can carry besides its text.
export interface SendExtra {
  readingHere?: ReadingHere;
  dictationAudio?: string;
}

// A conversation about to be opened: everything but the rows, which come from
// the thread file.
export type OpeningCall<M extends CallRow> = Omit<CallState<M>, "messages">;

// Where a door puts a conversation it reopens. `parentView` is the view the
// conversation this one came off was in, and only a door pressed while that one
// is on screen has it.
export interface ReopenAt {
  view: CallView;
  anchor: { x: number; y: number };
  parentView?: CallView;
}

export interface CallController<M extends CallRow, I extends StagedImage> {
  call: CallState<M> | null;
  // The open call and its view, for the handlers that cannot read React state —
  // the reader pane's capture-phase pointerdown is one.
  current(): CallState<M> | null;
  view(): CallView | "none";

  // Open a thread's conversation: its history plus the reply still being
  // written, and the images it stored. Opening sends nothing — an empty thread
  // waits for the reader to pick an opening intent or type.
  //
  // This is also every way out of an aside that is not a hangup, so it is where
  // the line an aside leaves on its parent is written.
  openThread(call: OpeningCall<M>, stored: ThreadMessage[]): void;
  // Open a conversation that already exists, as itself. The record says which
  // of the three kinds it is and what it is anchored on (reading/reopen.ts);
  // the door only says where on screen it opens. `initialSend` sends a line
  // into the conversation once React has drawn it (used when a voice call logs
  // into a book thread that was not open yet).
  reopenThread(thread: Thread, at: ReopenAt, initialSend?: { text: string }): void;
  /** Start keeping an aside once the reader speaks into it. */
  ensureAsideRecord(call: CallState<M>): void;
  // Step out of the book-level conversation into a side one on a span of one of
  // its replies (docs/03). The aside replaces it in this one slot. No-op unless
  // the open call is the book-level one, which is what keeps asides one level
  // deep from this end.
  openChatAside(anchor: AsideAnchor, mark?: ChatAsideMark): void;
  // Back to the conversation this aside came off, reopened as itself. No-op when
  // the open call is not an aside.
  returnFromAside(): void;
  // Whether a reply is still being written on that thread. The observation
  // sweeps ask before they read a transcript.
  isAnswering(threadId: string): boolean;
  // Send what the composer holds, then answer it. The passage a lesson entry
  // brought rides on the stored line (reading-here.ts). Dictation audio is turn-only.
  send(text: string, extra?: SendExtra): void;
  // Ask again after a turn that failed.
  retry(): void;
  stop(): void;

  showChat(): void;
  showReading(): void;
  // The ✕, Escape: the view goes away, the thread stays on its mark.
  hangUp(): void;
  // Touching the book, which is the same thing on a tablet.
  dismissOnPaneTouch(): void;
  // The conversation is thrown away, mark and all.
  deleteOpenThread(): void;
  // A mark was deleted from the trace list, taking its conversation and every
  // aside off it: the threads go from the file, their turns and staging go, and
  // the call goes too if it was on any of them. The mark itself is the shell's,
  // which is mid-deletion when it calls this.
  dropThread(annotationId: string, threadId: string | undefined): void;

  // The chapter the open conversation is parked on (docs/09), resolved against
  // the book's chapter table. Null on a mark-anchored thread, always: a mark's
  // conversation can be asked to teach a chapter without becoming a
  // conversation about one.
  focusChapter: TableChapter | null;
  // Clear the chapter the open conversation is parked on, from the ✕ on the
  // status row. read_chapter is what writes one (docs/09).
  setFocusChapter(chapter: number | null): void;

  // What opening and closing a book need (session/open-book.ts). Closing the
  // book ends the conversation, not the turn: an answer already asked for goes
  // on being written and lands in the thread file (docs/03, docs/68).
  captureHangup(): void;
  close(): void;
  discardStagedImages(): void;

  // The composer's staging, for the conversation on screen.
  pendingImages: I[];
  imageHint: string;
  stageImage(threadId: string, produce: () => Promise<CompressedImage>): void;
  noteImageHint(threadId: string, hint: string): void;
  removePendingImage(id: string): void;
}

// The mark an AI-pen stroke on a reply left behind, handed to openChatAside so
// the conversation it opens is anchored on it: the mark reopens it, and it is
// what the trace list and distillation see (docs/09).
export interface ChatAsideMark {
  annotationId: string;
  threadId: string;
}

export function useCall<M extends CallRow, I extends StagedImage>(
  host: CallHost<M, I>,
): CallController<M, I> {
  const {
    annsRef,
    bookIdRef,
    docIdRef,
    supplementsRef,
    bufferRef,
    ctxRef,
    currentFiguresRef,
    currentFulltextRef,
    distillAnnotations,
    pipelineRef,
    pushToast,
    removeMark,
    settingsRef,
  } = host;
  // The shapes the shell owns. It writes them as lambdas in the call, so they are
  // new objects on every render; the callbacks below read them through this ref
  // rather than depending on them, because a callback whose identity changed
  // every render would re-render the memoized reader pane on every keystroke.
  const shapes = useRef(host);
  shapes.current = host;

  // Which document's thread file a conversation is written to. The book's
  // for the lesson and everything pulled out of it, the document on screen
  // for a mark drawn on it (reading/session/documents.ts).
  const homeOf = useCallback(
    (call: ThreadOwner | null | undefined) =>
      threadHome(call, { bookId: bookIdRef.current, docId: docIdRef.current }),
    [bookIdRef, docIdRef],
  );

  // Which of the ways the call can change are allowed, and what each leaves
  // behind, are the reducer's (reading/call-state.ts).
  const [call, dispatch] = useReducer(callReducer<M>, null);
  const callRef = useRef<CallState<M> | null>(null);
  const callViewRef = useRef<CallView | "none">("none");

  // Turns still streaming, one per thread. The registry is a module and not a
  // ref of this hook: once a turn has been sent, only Stop and a deleted thread
  // cut it off, so it has to outlive the session that started it — the reader
  // closes, this tree goes, and the answer still lands (docs/03, docs/68).
  const liveTurnsRef = useRef(readingTurns<M>());
  // Images pasted into the composer, awaiting send, keyed by thread so an unsent
  // image stays on its own conversation. The two states below are only what the
  // open thread renders.
  const pendingRef = useRef(createPendingImages<I>(host.maxImages));
  const [pendingImages, setPendingImages] = useState<I[]>(NO_IMAGES);
  const [imageHint, setImageHint] = useState("");
  // The first thing the reader asked in a side conversation, recorded as they
  // press send rather than when it reaches the file. What the receipt names when
  // the file has not caught up yet (writeAsideReceipt); keyed by thread and
  // dropped with the thread.
  const firstAskRef = useRef(new Map<string, string>());
  const pendingSendRef = useRef<{ threadId: string; text: string } | null>(null);

  useEffect(() => {
    callViewRef.current = call?.view ?? "none";
    callRef.current = call;
    const pendingSend = pendingSendRef.current;
    if (pendingSend) {
      pendingSendRef.current = null;
      if (call?.threadId === pendingSend.threadId) sendRef.current(pendingSend.text);
    }
    // The composer shows the open conversation's own staging, and nothing when
    // no call is open. This runs on every call change, so switching threads and
    // hanging up both land here; the store hands back the same list identity
    // when nothing moved, so a streamed token does not re-render the composer.
    setPendingImages(call ? pendingRef.current.images(call.threadId) : NO_IMAGES);
    setImageHint(call ? pendingRef.current.hint(call.threadId) : "");
  }, [call]);

  // What is on screen, for the answers that land outside React: a delegated run
  // delivered back into a thread asks the same question this hook asks itself
  // (reading/deliver.ts). The refs are read when it is asked, so this registers
  // once and never goes stale.
  useEffect(
    () => setOpenCallPeek(() => ({ open: callRef.current, bookId: bookIdRef.current })),
    [bookIdRef],
  );
  // The same question for the durable runtime's lander, which puts up a card
  // only for an answer nobody watched land (reading/turn/durable-book.ts).
  useEffect(
    () =>
      setBookWatching((origin) =>
        watching(callRef.current, bookIdRef.current, { threadId: origin.threadId, bookId: origin.bookId }),
      ),
    [bookIdRef],
  );

  // A bell's turn on a thread (reading/turn/deliver.ts) is not this hook's, so
  // its rows are drawn whenever the registry says they changed.
  useEffect(
    () =>
      liveTurnsRef.current.listen((threadId) => {
        const live = liveTurnsRef.current.get(threadId);
        if (!live?.visiting || !live.rows || callRef.current?.threadId !== threadId) return;
        const rows = live.rows.map((row) => shapes.current.newRow(row));
        dispatch({ type: "turn-rows", threadId, after: live.visiting.after, rows });
      }),
    [],
  );

  // Every message this hook writes to a thread file carries an id it minted, so
  // the channel below can tell its own appends from everyone else's.
  const ownRef = useRef(createOwnAppends());
  // Two lines said in the same millisecond would be one row: every row here is
  // keyed by when it was said, and a steered line is keyed by it twice over
  // (the row, and the queue entry it maps to). Kept strictly increasing.
  const sendTsRef = useRef(0);
  const appendOwn = useCallback(
    (home: string, threadId: string, message: ThreadMessage) =>
      appendMessage(home, threadId, ownRef.current.mint(message)),
    [],
  );

  // A conversation the reader has open can be written to by something that is
  // not this view: the soul answers a delegated run into the thread it was sent
  // from (soul/bell.ts), and because the reader is looking at that thread no
  // card is put in the box for it (docs/68) — this is the whole delivery. So the
  // row is appended here as it lands, instead of appearing only once the reader
  // gives up, closes the conversation and opens it again.
  //
  // Stored images are not hydrated: what arrives this way is the soul's prose.
  useEffect(
    () =>
      onThreadMessage((append) => {
        const c = callRef.current;
        const home = homeOf(c);
        const message = arrivedMessage(
          append,
          c && home ? { threadId: c.threadId, home } : null,
          ownRef.current,
        );
        if (!message) return;
        const row = shapes.current.toDisplay([message])[0];
        if (!row) return;
        // A later version of a row already drawn replaces it in place.
        if (append.update) {
          dispatch({ type: "row-updated", threadId: append.threadId, row, preserveImages: !!message.images?.length });
        } else {
          dispatch({ type: "row-arrived", threadId: append.threadId, row });
        }
      }),
    [homeOf],
  );

  // Push a thread's staging into what the composer renders. Every write goes
  // through here, and a write to a thread that is not the one on screen (a
  // compression landing after the user moved on) only updates the store.
  const showPending = useCallback((threadId: string) => {
    if (callRef.current?.threadId !== threadId) return;
    setPendingImages(pendingRef.current.images(threadId));
    setImageHint(pendingRef.current.hint(threadId));
  }, []);

  // The open book's chapters and the chapter this conversation is parked on
  // (docs/09). Held here rather than read at render because both come off disk:
  // the table from the book's outline / spine state / prep plan, the focus from
  // the thread file — which read_chapter also writes to, mid-turn, so the focus
  // is re-read whenever a turn settles as well as when a chip sets it.
  const [chapters, setChapters] = useState<TableChapter[] | null>(null);
  const chaptersRef = useRef<TableChapter[] | null>(null);
  chaptersRef.current = chapters;
  const [focusChapter, setFocusChapterState] = useState<TableChapter | null>(null);

  const syncFocusChapter = useCallback(() => {
    const bookId = bookIdRef.current;
    const c = callRef.current;
    if (!bookId || !c || c.isBook !== true) {
      setFocusChapterState(null);
      return;
    }
    const n = getThread(bookId, c.threadId)?.focusChapter ?? null;
    const table = chaptersRef.current;
    setFocusChapterState(n === null || !table ? null : chapterByNumber(table, n));
  }, [bookIdRef]);

  const openThreadId = call?.threadId ?? null;
  const openIsBook = call?.isBook === true;
  useEffect(() => {
    if (!openIsBook) {
      setChapters(null);
      setFocusChapterState(null);
      return;
    }
    let alive = true;
    void (async () => {
      const bookId = bookIdRef.current;
      if (!bookId) return;
      const ft = (await currentFulltextRef.current) ?? null;
      const table = await loadChapterTable(
        bookId,
        ft,
        pipelineRef.current?.snapshot().state?.chapters ?? [],
      ).catch(() => null);
      if (!alive) return;
      chaptersRef.current = table;
      setChapters(table);
      syncFocusChapter();
    })();
    return () => {
      alive = false;
    };
  }, [openIsBook, openThreadId, bookIdRef, currentFulltextRef, pipelineRef, syncFocusChapter]);

  const setFocusChapter = useCallback(
    (chapter: number | null) => {
      const bookId = bookIdRef.current;
      const c = callRef.current;
      if (!bookId || !c || c.isBook !== true) return;
      setThreadFocusChapter(bookId, c.threadId, chapter);
      syncFocusChapter();
    },
    [bookIdRef, syncFocusChapter],
  );

  const noteImageHint = useCallback(
    (threadId: string, hint: string) => {
      pendingRef.current.setHint(threadId, hint);
      showPending(threadId);
    },
    [showPending],
  );

  // Stage an image for the next send on one thread: a placeholder shows
  // immediately, the async compression runs, then the ready preview swaps in (or
  // it is dropped, with a hint, on failure). Capped per conversation.
  const stageImage = useCallback(
    (threadId: string, produce: () => Promise<CompressedImage>) => {
      const pending = pendingRef.current;
      const id = crypto.randomUUID();
      if (!pending.add(threadId, shapes.current.loadingImage(id))) {
        noteImageHint(threadId, shapes.current.imageLimitHint);
        return;
      }
      showPending(threadId);
      produce().then(
        (img) => {
          pending.replace(threadId, id, shapes.current.readyImage(id, img));
          showPending(threadId);
        },
        (e) => {
          console.error("failed to process pasted image", e);
          pending.remove(threadId, id);
          noteImageHint(threadId, e instanceof Error ? e.message : "Couldn't process that image");
        },
      );
    },
    [showPending, noteImageHint],
  );

  const removePendingImage = useCallback(
    (id: string) => {
      const threadId = callRef.current?.threadId;
      if (!threadId) return;
      pendingRef.current.remove(threadId, id);
      showPending(threadId);
    },
    [showPending],
  );

  // Load a thread's stored images (filenames -> base64) and patch them into the
  // open call so the bubbles show them. Async so opening a thread stays instant.
  const hydrateThreadImages = useCallback((threadId: string, msgs: ThreadMessage[]) => {
    const withImages = msgs.filter((m) => m.images && m.images.length > 0);
    if (withImages.length === 0) return;
    void (async () => {
      const loaded = new Map<number, CompressedImage[]>();
      for (const m of withImages) {
        loaded.set(m.ts, await readThreadImages(threadId, m.images as string[]));
      }
      dispatch({ type: "images-loaded", threadId, images: loaded });
    })();
  }, []);

  // The reader's lines that no run took (docs/72): the turn ended — stopped,
  // failed, answered, or cut by the stall watch — with them still waiting.
  // Each goes into the thread file at the moment it was said, and its queued
  // mark comes off. Whether a turn is then started on them is the caller's call.
  const fileLines = useCallback(
    (threadId: string, home: string, lines: readonly { text: string; ts: number }[]): boolean => {
      for (const line of lines) {
        appendOwn(home, threadId, { role: "user", text: line.text, ts: line.ts });
        dispatch({ type: "row-delivered", threadId, ts: line.ts });
      }
      return lines.length > 0;
    },
    [appendOwn],
  );

  // runTurn calls itself: lines the reader said that no run took open the
  // turn that answers them, and a stalled turn is asked again. Through a ref
  // rather than the binding, which does not exist yet inside its own body.
  const runTurnRef = useRef<
    | ((threadId: string, annotationId: string, home: string, attempt?: number, resumed?: ResumedBookTurn) => void)
    | null
  >(null);

  // Run one assistant turn for a thread on the durable runtime (docs/soul/87):
  // assemble the reading context, start the turn, and draw every view of it
  // as the turn's rows. What landed is written into the thread file by the
  // runtime (reading/turn/durable-book.ts); this writes only the reader's lines
  // no run took. Stable (reads refs). No-ops when no provider is configured —
  // the shell puts the Settings guidance where the conversation would be.
  //
  // The turn belongs to its thread, not to the view: closing the bubble leaves
  // it running (docs/03), and its rows are kept on the liveTurns entry so a
  // reopened conversation picks the stream back up.
  //
  // `resumed` is a turn already in flight on the thread when it was opened —
  // after a restart, the one recovery resumed (docs/soul/87, "被杀之后"). It
  // is followed instead of assembled and started, and from there on it is
  // this session's turn like any other: drawn, stopped, steered and ended here.
  const runTurn = useCallback((
    threadId: string,
    annotationId: string,
    home: string,
    attempt = 0,
    resumed?: ResumedBookTurn,
    dictation?: { ts: number; audio: TurnDictationAudio },
  ) => {
    const bookId = bookIdRef.current;
    const docId = docIdRef.current;
    const s = settingsRef.current;
    const providerId = s.defaultProviderId;
    const modelId = s.defaultModelId;
    if (!bookId || (!resumed && (!docId || !providerId || !modelId))) return;
    const liveTurns = liveTurnsRef.current;
    const controller = new AbortController();

    // The reader's line this turn answers is the last one in the file, and
    // every row the turn draws comes after it. A resumed turn's rows come
    // after its start: a bell's turn answers no line in the file.
    const stored = getThread(home, threadId)?.messages ?? [];
    let said: ThreadMessage | undefined;
    for (const m of stored) if (m.role === "user") said = m;
    const after = resumed?.after ?? said?.ts ?? 0;
    // On screen until the runtime projects the turn's first row.
    const placeholder = shapes.current.newRow({
      role: "ai",
      text: "",
      ts: Math.max(Date.now(), ...stored.map((m) => m.ts + 1)),
      streaming: true,
    });
    // Rides the answering row on screen only: persisted, it would replay next
    // turn as if the model had written it.
    let notice = "";
    // The watch on the turn's start (watchStart), from assembly to the first view.
    let starting: { stop(): void } | undefined;

    // The turn's rows as the runtime last projected them, then the reader's
    // lines no run has taken yet. Mirrored on the registry entry, which goes
    // on being written after the bubble is closed.
    const withUnsent = (rows: M[], unsent: readonly M[]): M[] => [
      ...rows,
      ...unsent.filter((u) => !rows.some((r) => r.role === "user" && r.ts === u.ts)),
    ];
    const draw = (projected: M[]) => {
      const live = liveTurns.get(threadId);
      if (live?.controller !== controller) return;
      const rows = withUnsent(projected.length > 0 ? projected : [placeholder], live.unsent ?? []);
      live.rows = rows;
      dispatch({ type: "turn-rows", threadId, after, rows });
    };

    // The mark this conversation hangs off, and where a card pointing back at it
    // would land. Both read now rather than when the turn settles: the marks and
    // the reading position belong to the open book, and by the time an answer
    // arrives the reader may have closed it.
    const ann = annsRef.current.get(annotationId);
    const pageIndex = ctxRef.current.pageIndex;
    const page =
      annotationPage(ann as { position?: { pageIndex?: number } } | undefined) ??
      (typeof pageIndex === "number" ? pageIndex + 1 : null);

    // A turn that ends without a reply. The row it leaves behind, whether a
    // toast goes up and whether Retry is offered all follow from which kind it
    // was (reading/turn.ts), so the refusal paths cannot pick up the error
    // path's red banner or its "couldn't reach the model". The failure is a row
    // of its own under what the turn wrote.
    //
    // With the conversation closed there is no row to leave behind and no Retry
    // to press: the toast carries the whole failure, for every kind. A turn
    // that failed unseen leaves nothing in the thread, so the card is its only
    // trace; a refusal is the turn declining to be taken and gets none. An
    // answer's card is the runtime's to put up (reading/turn/durable-book.ts).
    const showFailure = (kind: TurnFailure, message: string, rows: M[], tail: M[]) => {
      const view = turnFailureView(kind, message);
      if (callRef.current?.threadId === threadId) {
        const inline = shapes.current.failureInline && callRef.current.view === "chat-main";
        if (view.toast && !inline) pushToast("error", view.toast);
        const ts = Math.max(placeholder.ts, ...rows.map((r) => r.ts + 1));
        const failed = shapes.current.newRow({ role: "ai", text: "", ts });
        dispatch({ type: "turn-rows", threadId, after, rows: [...rows, failed, ...tail] });
        dispatch({
          type: "row-changed",
          threadId,
          ts,
          change: view.as === "notice" ? { kind: "refusal", text: view.text } : { kind: "error", text: view.text },
          error: view.retry,
        });
      } else {
        const marked = annsRef.current.get(annotationId)?.text;
        pushToast("error", backgroundFailureToast(kind, typeof marked === "string" ? marked : "", message));
      }
      if (kind === "error" && !watching(callRef.current, bookIdRef.current, { threadId, bookId })) {
        void boxUnseenTurn({ threadId, ts: placeholder.ts, bookId, annotationId, page, outcome: { kind: "error", message } });
      }
    };

    // How the turn ended, drawn and filed. A thread deleted meanwhile has no
    // entry left: nothing to show and nowhere to write.
    const finish = (end: BookTurnEnd) => {
      starting?.stop();
      const live = liveTurns.settle(threadId, controller);
      if (!live) return;
      const unsent = live.unsent ?? [];
      const withdrawn = end.kind === "stopped" || end.kind === "stalled" ? end.steers : [];
      const steers = withdrawn.map((steer) => ({ text: steer.text, ts: steer.ts ?? Date.now() }));
      // Everything the reader said that no run took, in the order it was said.
      const owed = [...steers, ...unsent.filter((u) => !steers.some((steer) => steer.ts === u.ts))].sort(
        (a, b) => a.ts - b.ts,
      );
      const lines = (list: readonly { text: string; ts: number }[]) =>
        list.map((line) => shapes.current.newRow({ role: "user", text: line.text, ts: line.ts }));

      if (end.kind === "stalled") {
        // The stream went silent and the watch cut it (legion/durable/stall.ts):
        // the app was switched away mid-answer and the connection did not
        // survive being frozen. The run was superseded, so nothing landed; the
        // half-written rows go, what the reader said goes into the file, and the
        // question is asked again — once (docs/pitfall/390). A second stall is
        // shown like any other failure.
        const said = lines(owed);
        dispatch({ type: "turn-rows", threadId, after, rows: said });
        fileLines(threadId, home, owed);
        live.onSettled?.();
        const next = afterStall(attempt);
        if (next.askAgain) runTurnRef.current?.(threadId, annotationId, home, attempt + 1);
        else showFailure("error", next.message, said, []);
        return;
      }

      const rows = end.rows.map((row) => shapes.current.newRow(row));
      // The owed lines the last view did not carry go under the turn's rows.
      const tail = lines(owed.filter((line) => !rows.some((r) => r.role === "user" && r.ts === line.ts)));
      if (end.kind === "answered") {
        let last = -1;
        rows.forEach((row, i) => {
          if (row.role === "ai") last = i;
        });
        if (notice && last >= 0) rows[last] = { ...rows[last]!, notice };
        dispatch({ type: "turn-rows", threadId, after, rows: [...rows, ...tail] });
        // read_chapter may have parked the conversation on a chapter while the
        // turn ran (docs/09); the status row is how the reader finds out.
        syncFocusChapter();
        // A hangup that happened mid-answer waited for this (see captureHangup):
        // distillation reads the thread file, which now holds the reply.
        live.onSettled?.();
        // The reader spoke and the turn finished before a run took it: what
        // they said is still owed an answer, and it opens the next turn.
        if (fileLines(threadId, home, owed)) runTurnRef.current?.(threadId, annotationId, home);
        return;
      }

      // What a stopped or failed turn produced stays as finished rows; a row
      // that produced nothing is not a row.
      const kept = rows.filter((r) => r.role === "user" || r.text !== "" || (r.tools?.length ?? 0) > 0);
      if (end.kind === "stopped") {
        dispatch({ type: "turn-rows", threadId, after, rows: [...kept, ...tail] });
        live.onSettled?.();
        // Stopping cuts off the answer, not the reader: anything they said that
        // no run took opens the next turn instead of going down with this one.
        if (fileLines(threadId, home, owed)) runTurnRef.current?.(threadId, annotationId, home);
        return;
      }
      if (end.kind === "failed") console.error("agent turn failed", end.message);
      showFailure(end.kind === "refused" ? "refusal" : "error", end.message, kept, tail);
      live.onSettled?.();
      // Retry and asking again are for the turn that just failed, so nothing
      // is started on what the reader said into it.
      fileLines(threadId, home, owed);
    };

    const onRows = (rows: CallRow[]) => draw(rows.map((row) => shapes.current.newRow(row)));
    // The turn's handle goes on the entry, and its ending is drawn when it comes.
    const follow = async (driven: DrivenBookTurn) => {
      // Started: from here the turn's own stall watch has it.
      starting?.stop();
      const live = liveTurns.get(threadId);
      if (live?.controller !== controller) {
        // Stopped, or the thread deleted, while the turn was starting.
        driven.stop();
      } else {
        live.durable = gateSteers({ steer: driven.steer, stop: driven.stop });
        // Lines said while the turn was being assembled go in now.
        for (const row of live.unsent ?? []) steerIn(live, row);
      }
      finish(await driven.ended);
    };

    liveTurns.start({ threadId, bookId, home, controller, message: placeholder, rows: [placeholder] });
    dispatch({ type: "turn-started", threadId, row: placeholder });

    if (resumed) {
      resumed
        .follow(onRows)
        .then(follow)
        .catch((e: unknown) => finish({ kind: "failed", rows: [], message: e instanceof Error ? e.message : String(e) }));
      return;
    }

    void (async () => {
      // Checked above; a resumed turn needs none of them.
      if (!docId || !providerId || !modelId) return;
      try {
        // Assemble the live reading context and topic-scoped tools (M6). The
        // current book's extraction may still be running; await it so the AI can
        // see the page. Thread images (stored as filenames) are read back too.
        const currentFulltext = (await currentFulltextRef.current) ?? null;
        const figures = (await currentFiguresRef.current)?.figures ?? [];
        // From here to the turn's first view nothing waits on the book: a start
        // that never comes back (the runtime not opening, its storage stuck) is
        // cut and shown as failed, and a turn that turns up after that is stopped
        // (follow).
        if (!controller.signal.aborted) {
          starting = (shapes.current.startWatch ?? watchStart)(() => {
            finish({ kind: "failed", rows: [], message: START_STALL_MESSAGE });
            controller.abort();
          });
        }
        const supplements = supplementsRef.current;
        const viewing = supplements.find((one) => one.hash === docId) ?? null;
        const audiobook = shapes.current.audiobookRef?.current;
        const turn = await buildReadingTurn({
          bookId,
          ...(audiobook ? { audiobook } : {}),
          docId,
          viewing: viewing ? { title: viewing.title } : null,
          supplements,
          threadId,
          annotationId,
          annotation: ann,
          annotations: [...annsRef.current.values()],
          fulltext: currentFulltext,
          figures,
          buffer: bufferRef.current,
          context: ctxRef.current,
          settings: s,
          getPipeline: () => pipelineRef.current,
          distillAnnotations,
          onSupplement: () => shapes.current.onSupplement?.(),
          onSupplementGone: (hash) => shapes.current.onSupplementGone?.(hash),
          signal: controller.signal,
        });
        if (!turn || controller.signal.aborted) {
          // Stopped or deleted while reading history: nothing to show. A desk that
          // opened into nothing with nobody stopping it is a failure like any other.
          if (controller.signal.aborted) liveTurns.settle(threadId, controller);
          else finish({ kind: "failed", rows: [], message: "the book could not be opened for the turn" });
          return;
        }
        // The turn could not be assembled small enough to leave the model room to
        // answer. Say so instead of sending it: an over-full request comes back one
        // token long with a normal `done` and no error (docs/pitfall/65), which
        // reads as a one-word reply. No Retry offered — the same inputs assemble
        // the same call, so there is nothing for a second press to change.
        if (turn.refusal) {
          finish({ kind: "refused", rows: [], message: turn.refusal });
          return;
        }
        notice = turn.notice;
        const durable = await readingDurable();
        if (controller.signal.aborted) return;
        if (!durable) throw new Error("the turn runtime has not started");
        const { history, line } = splitAssembled(turn.messages);
        // The page window's images ride the reader's line (reading/turn.ts).
        const content = line?.role === "user" && typeof line.content !== "string" ? line.content : undefined;
        const byName = new Map(turn.tools.map((tool) => [tool.name, tool]));
        const thinkingLevel = toReasoning(s.chatThinking);
        const origin: BookOrigin = {
          ...(turn.origin?.place === "book"
            ? turn.origin
            : { place: "book" as const, bookId, threadId, ...(annotationId ? { annotationId } : {}) }),
          home,
        };
        const driven = await driveBookTurn(
          durable,
          {
            origin,
            line: { text: said?.text ?? "", ts: after, ...(content ? { content } : {}) },
            ...(dictation?.ts === after && dictation.audio.transcript === said?.text
              ? { dictationAudio: dictation.audio } : {}),
            systemPrompt: turn.systemPrompt,
            history,
            tools: turn.tools,
            model: { provider: providerId, modelId },
            ...(thinkingLevel ? { thinkingLevel } : {}),
            telemetry: { surface: "reading", inline: turn.inline },
            describe: (name, args) => {
              const tool = byName.get(name);
              if (!tool) return { label: name };
              return {
                label: toolLabel(tool, args as Record<string, unknown>),
                ...(tool.quiet ? { quiet: true as const } : {}),
              };
            },
          },
          onRows,
        );
        await follow(driven);
      } catch (e) {
        // Anything thrown on the way — the book's text or figures, the desk, the
        // runtime, the turn's start — ends the turn as a failure with Retry. Left
        // unhandled it would keep the placeholder spinning and swallow every
        // later line on the thread as a queued steer.
        finish({ kind: "failed", rows: [], message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [
    annsRef,
    bookIdRef,
    docIdRef,
    supplementsRef,
    bufferRef,
    ctxRef,
    currentFiguresRef,
    currentFulltextRef,
    distillAnnotations,
    pipelineRef,
    fileLines,
    pushToast,
    settingsRef,
    syncFocusChapter,
  ]);
  runTurnRef.current = runTurn;

  // The conversation an aside goes back to, with the record holding it. Null
  // when there is nowhere to go: no record under the parent link (deleted, here
  // or on another device), or a record that is itself an aside — which one level
  // deep says cannot happen and only a sync from a bad writer can produce.
  //
  // The receipt and the way back read this same answer, so a line is never left
  // on a conversation the reader is not returned to.
  const parentOf = useCallback(
    (c: CallState<M>): { parent: Thread; back: AsideReturn } | null => {
      const bookId = bookIdRef.current;
      if (!bookId || !c.aside) return null;
      const parent = getThread(bookId, c.aside.parentThreadId);
      if (!parent) return null;
      const back = asideReturn(parent);
      return back ? { parent, back } : null;
    },
    [bookIdRef],
  );

  // The line an aside leaves on the conversation it came off (docs/09): a
  // footnote row the reader sees under the lesson's last message and a sentence
  // the model reads on its next turn, both taken from the aside's own first
  // question. No second model call, so closing an aside waits for nothing.
  //
  // Written to the parent's file, never to the screen: the reader either goes
  // back to the parent, which is reopened from that file a moment later, or they
  // hang up, and then there is no screen to write to. Idempotent — reopening an
  // aside from its chip and stepping back again must not restate it
  // (reading/aside.ts).
  const writeAsideReceipt = useCallback(
    (c: CallState<M>) => {
      const bookId = bookIdRef.current;
      if (!bookId || !c.aside) return;
      const to = parentOf(c);
      if (!to) return;
      // An aside with no record was never asked anything in and was never
      // written down (ensureAsideRecord). Nothing to report, and a chip would
      // point at a conversation that does not exist — which is also the answer
      // after the reader deletes the one they are in.
      const own = getThread(bookId, c.threadId);
      if (!own) return;
      // Normally the question comes off the file. But a send with an image
      // attached writes the image out before the message, and Back pressed
      // inside that window would leave a side conversation whose question is
      // real and whose parent says nothing was asked. What the reader pressed
      // send on is remembered as they press it, and stands in until the file
      // catches up.
      const remembered = firstAskRef.current.get(c.threadId);
      const asked = own.messages.some((m) => m.role === "user" && m.text.trim() !== "");
      const receipt = asideReceipt({
        threadId: c.threadId,
        span: c.aside.span,
        // Where the reader stepped out, for the row. A mark drawn in the book
        // has a page; a chat mark has none, and the row shows the words the
        // aside was pulled out of instead.
        page: annotationPage(
          annsRef.current.get(c.annotationId) as
            | { position?: { pageIndex?: number } }
            | undefined,
        ),
        messages:
          asked || !remembered
            ? own.messages
            : [...own.messages, { role: "user" as const, text: remembered }],
        parent: to.parent.messages,
      });
      if (!receipt) return;
      const card = receipt.card as unknown as PersistedCardPayload;
      if (receipt.mode === "merge") {
        // Asides left one after another with nothing said in the lesson between
        // them are one row, not one each: the sentence joins that row's text and
        // the aside joins its card, in place (reading/aside.ts).
        patchThreadMessage(bookId, to.parent.id, receipt.ts, {
          text: receipt.text,
          parts: [{ type: "card", id: receipt.cardId, card }],
        });
        return;
      }
      appendOwn(bookId, to.parent.id, {
        role: "ai",
        text: receipt.text,
        ts: Date.now(),
        parts: [
          {
            type: "card",
            // The shell's card ids, like every other card this layer raises. The
            // fallback is for a surface with no card channel at all, where the
            // sentence still has to be written even though nothing will draw the
            // row; one row per run of asides, so the first one's id serves.
            id: shapes.current.cards?.id("aside") ?? `aside-${c.threadId}`,
            card,
          },
        ],
      });
    },
    [annsRef, bookIdRef, parentOf],
  );

  // A thread opened with a turn in flight that no entry here holds — after a
  // restart, the one recovery resumed — is joined: drawn as it streams, with
  // Stop and steering on it (docs/soul/87, "被杀之后"). Until the runtime has
  // said whether there is one, a line said on the thread waits (send).
  const lookingRef = useRef(new Map<string, Promise<void>>());
  // The reader's last line on the open thread went unanswered and nothing is
  // on its way to answer it: the failure row that said so lived on screen only
  // (turn/unanswered.ts). It goes back, with Retry.
  const offerRetryIfUnanswered = useCallback(
    (threadId: string, home: string) => {
      if (liveTurnsRef.current.has(threadId)) return;
      const s = settingsRef.current;
      if (!s.defaultProviderId || !s.defaultModelId) return;
      const line = unansweredLine(getThread(home, threadId)?.messages ?? [], Date.now());
      if (!line) return;
      // As the rows after the line, so a second look puts no second row; the
      // reducer drops both for a call that has moved to another thread.
      const ts = line.ts + 1;
      const failed = applyRowChange(shapes.current.newRow({ role: "ai", text: "", ts }), {
        kind: "error",
        text: `⚠️ ${UNANSWERED_TEXT}`,
      });
      dispatch({ type: "turn-rows", threadId, after: line.ts, rows: [failed] });
      dispatch({ type: "row-changed", threadId, ts, change: { kind: "error", text: failed.text }, error: true });
    },
    [settingsRef],
  );
  const joinInFlight = useCallback((threadId: string, annotationId: string, home: string) => {
    if (liveTurnsRef.current.has(threadId)) return;
    const pending = readingDurable();
    const looking: Promise<void> = (async () => {
      try {
        const resumed = pending ? await resumedBookTurn(await pending, { home, threadId }) : undefined;
        if (liveTurnsRef.current.has(threadId)) return;
        if (resumed) {
          runTurnRef.current?.(threadId, annotationId, home, 0, resumed);
          return;
        }
      } catch (e) {
        console.warn("could not look for a turn in flight", e);
      }
      offerRetryIfUnanswered(threadId, home);
    })().finally(() => {
      if (lookingRef.current.get(threadId) === looking) lookingRef.current.delete(threadId);
    });
    lookingRef.current.set(threadId, looking);
  }, [offerRetryIfUnanswered]);

  const openThread = useCallback(
    (opening: OpeningCall<M>, stored: ThreadMessage[]) => {
      const { threadId } = opening;
      // Leaving an aside for another conversation — back to the lesson, the
      // top-bar button, a mark tapped on the page, the trace list. Every one of
      // them comes through here, so the receipt is written once, here, rather
      // than at each door (the ✕ and Escape are hangUp's).
      const leaving = callRef.current;
      if (leaving?.aside && leaving.threadId !== threadId) writeAsideReceipt(leaving);
      // Thread history the way an opening view shows it: what the file holds,
      // plus the reply still being written if that thread has a turn running.
      // Reopening a mark mid-answer joins the stream where it is, instead of
      // showing nothing until the answer lands.
      const messages = liveTurnsRef.current.withLive(threadId, shapes.current.toDisplay(stored));
      dispatch({ type: "opened", call: { ...opening, messages } });
      hydrateThreadImages(threadId, stored);
      // A turn starts on a line in the file, so an empty thread has none in flight.
      const home = homeOf(opening);
      if (home && stored.length > 0) joinInFlight(threadId, opening.annotationId, home);
      // An empty thread sends nothing (docs/03). Marking a passage says the
      // reader wants something here, not which thing, so the empty conversation
      // offers the opening intents (reading/intents.ts) and waits — one press is
      // an ordinary send from there on.
    },
    [hydrateThreadImages, writeAsideReceipt, homeOf, joinInFlight],
  );

  // Every door back into a conversation that already exists: a mark on the page,
  // a mark on a reply, a trace row, a receipt chip, the top bar's blackboard.
  // None of them decides what the conversation is — the record does.
  const reopenThread = useCallback(
    (thread: Thread, at: ReopenAt, initialSend?: { text: string }) => {
      const opening = reopenCall(thread, markExcerpt(annsRef.current.get(thread.annotationId)), at.parentView);
      pendingSendRef.current = initialSend ? { threadId: thread.id, text: initialSend.text } : null;
      openThread({ ...opening, view: at.view, anchor: at.anchor }, thread.messages);
    },
    [annsRef, openThread],
  );

  // Step out of the lesson onto a span of one of its replies (docs/03).
  //
  // Nothing is written down here. A conversation pulled out of a reply has no
  // mark and no place in the trace list, so one the reader asked nothing in
  // could never be reached again — and it would still be in the book's threads
  // file forever, enumerated by every later pass over it (the distillation
  // arrears sweep). A tap on the control that was not meant, or was
  // thought better of, costs nothing at all; the record arrives with the first
  // question (ensureAsideRecord).
  const openChatAside = useCallback(
    (anchor: AsideAnchor, mark?: ChatAsideMark) => {
      const c = callRef.current;
      // Only off the lesson. An aside off an aside is the one thing this shape
      // does not do, and a mark's conversation is not what this opens from.
      if (!c || c.isBook !== true) return;
      const bookId = bookIdRef.current;
      // Drawn with the AI pen (docs/09), so it left a mark on the reply. The
      // record is written now rather than at the first question, because the
      // mark is a door into this conversation from the moment it exists — the
      // same reason one drawn on the page is written when it is drawn.
      if (mark && bookId) {
        createAsideThread(bookId, mark.threadId, {
          parentThreadId: c.threadId,
          annotationId: mark.annotationId,
          asideAnchor: anchor,
        });
      }
      openThread(
        {
          threadId: mark ? mark.threadId : crypto.randomUUID(),
          // A span selected with no pen leaves nothing behind; one the AI pen
          // drew is anchored on its mark as well as on the words.
          annotationId: mark ? mark.annotationId : "",
          aside: {
            parentThreadId: c.threadId,
            from: "chat",
            span: anchor.text,
            anchor,
            parentView: c.view,
          },
          view: "chat-main",
          anchor: { x: 0, y: 0 },
        },
        [],
      );
    },
    [openThread, bookIdRef],
  );

  // A side conversation is written down the first time the reader asks something
  // in it. One drawn on the page is written down when it is drawn instead
  // (App.tsx: onSaveAnnotations) — its mark is a door into it from that moment,
  // and the mark carries the thread id.
  const ensureAsideRecord = useCallback(
    (c: CallState<M>) => {
      const bookId = bookIdRef.current;
      if (!bookId || c.aside?.from !== "chat" || !c.aside.anchor) return;
      if (getThread(bookId, c.threadId)) return;
      createAsideThread(bookId, c.threadId, {
        parentThreadId: c.aside.parentThreadId,
        asideAnchor: c.aside.anchor,
      });
    },
    [bookIdRef],
  );

  // Sending again once the thread's turn in flight is known (joinInFlight).
  const sendRef = useRef<(text: string, extra?: SendExtra) => void>(() => {});
  // Sending appends the user line (with any ready staged images, persisted to
  // disk) then streams the reply. Empty text with images is allowed; images
  // still compressing block the send (the composer disables it too).
  const send = useCallback(
    (text: string, extra?: SendExtra) => {
      const c = callRef.current;
      const home = homeOf(c);
      if (!c || !home) return;
      // Not yet known whether the thread has a turn in flight: the line waits
      // to steer it, or to start the next one once it has landed.
      const looking = lookingRef.current.get(c.threadId);
      if (looking) {
        void looking.then(() => {
          const current = callRef.current;
          if (current?.threadId === c.threadId && homeOf(current) === home) sendRef.current(text, extra);
        });
        return;
      }
      const pending = pendingRef.current;
      const staged = pending.images(c.threadId);
      const trimmed = text.trim();
      const images = shapes.current.sendableImages(staged);
      if (!images) return; // wait for compression
      if (!trimmed && images.length === 0) return;
      // A turn is already running on this thread, so this is not a second turn
      // but a line into the one in flight (docs/72): it is drawn under the
      // reply being written, marked as waiting, and the runtime hands it to the
      // model at the end of the round. Nothing is aborted and nothing is
      // rewound.
      //
      // Images do not ride a steer (the queue carries text), so they stay
      // staged for the next ordinary send rather than being dropped, and a
      // send that is only images is not one this can carry.
      const live = liveTurnsRef.current.get(c.threadId);
      const ts = Math.max(Date.now(), sendTsRef.current + 1);
      sendTsRef.current = ts;
      if (live) {
        if (!trimmed) return;
        const row = shapes.current.newRow({
          role: "user",
          text: trimmed,
          ts,
          queued: true,
          ...(extra?.readingHere ? { readingHere: extra.readingHere } : {}),
        });
        live.unsent = [...(live.unsent ?? []), row];
        dispatch({ type: "row-appended", threadId: c.threadId, row });
        steerIn(live, row);
        return;
      }
      // Both before the await below, because both are what the reader just did:
      // the side conversation they are asking in becomes a record now, and what
      // they asked is remembered now, so a Back pressed while the images are
      // being written out still finds a conversation with a question in it.
      ensureAsideRecord(c);
      if (c.aside && trimmed && !firstAskRef.current.has(c.threadId)) {
        firstAskRef.current.set(c.threadId, trimmed);
      }
      const sentBook = bookIdRef.current;
      // Only this conversation's staging goes; another thread's images are still
      // waiting for their own send.
      pending.take(c.threadId);
      showPending(c.threadId);
      void (async () => {
        let imageNames: string[] = [];
        if (images.length > 0) {
          try {
            imageNames = await saveThreadImages(c.threadId, images);
          } catch (e) {
            console.error("failed to persist pasted images", e);
            pushToast("warn", "Pasted image could not be saved");
            pending.restore(c.threadId, staged); // give them back so the send can be retried
            showPending(c.threadId);
            return;
          }
        }
        const wav = sentBook === bookIdRef.current ? extra?.dictationAudio : undefined;
        const id = wav && trimmed ? newThreadMessageId() : undefined;
        // Persist filenames; display the base64 we already have in hand.
        const persistMsg: ThreadMessage = {
          role: "user",
          text: trimmed,
          ts,
          ...(id ? { id } : {}),
          ...(imageNames.length ? { images: imageNames } : {}),
          ...(extra?.readingHere ? { readingHere: extra.readingHere } : {}),
        };
        appendOwn(home, c.threadId, persistMsg);
        const row = shapes.current.newRow({
          role: "user",
          text: trimmed,
          ts,
          ...(id ? { id } : {}),
          ...(images.length ? { images } : {}),
          ...(extra?.readingHere ? { readingHere: extra.readingHere } : {}),
        });
        dispatch({ type: "row-appended", threadId: c.threadId, row });
        const dictation: { ts: number; audio: TurnDictationAudio } | undefined = wav && id ? {
          ts,
          audio: {
            wav,
            transcript: trimmed,
            correct: (after) => correctThreadDictation(home, c.threadId, id, trimmed, after),
          },
        } : undefined;
        runTurn(c.threadId, c.annotationId, home, 0, undefined, dictation);
      })();
    },
    [bookIdRef, homeOf, ensureAsideRecord, pushToast, runTurn, showPending],
  );
  sendRef.current = send;

  const retry = useCallback(() => {
    const c = callRef.current;
    const home = homeOf(c);
    if (c && home) runTurn(c.threadId, c.annotationId, home);
  }, [homeOf, runTurn]);

  // The stop button: end the open thread's turn. The runtime keeps the half
  // sentence and the receipts and lands them; how the turn ended is drawn by
  // runTurn when it settles.
  const stop = useCallback(() => {
    const c = callRef.current;
    if (!c) return;
    const live = liveTurnsRef.current.get(c.threadId);
    if (!live) return;
    if (live.durable) {
      live.durable.stop();
      return;
    }
    liveTurnsRef.current.stop(c.threadId);
    // A bell's turn still being assembled (reading/turn/deliver.ts): the abort
    // is the whole of stopping it, and what the reader said goes into the file.
    if (live.visiting) {
      fileLines(live.threadId, live.home, live.unsent ?? []);
      return;
    }
    // Still being assembled: nothing was asked, so nothing is kept.
    dispatch({ type: "row-dropped", threadId: c.threadId, ts: live.message.ts });
    live.onSettled?.();
    // Stopping cuts off the answer, not the reader: anything they said opens
    // the next turn instead of going down with this one (docs/72).
    if (fileLines(live.threadId, live.home, live.unsent ?? [])) {
      runTurnRef.current?.(live.threadId, c.annotationId, live.home);
    }
  }, [fileLines]);

  // Hangup bookkeeping (docs/02, docs/03): log the end of the conversation and
  // kick the silent observation distillation over its persisted transcript. Reads
  // refs so it is stable; no-ops when nothing is open. Distillation runs in the
  // background with no UI — the observations panel shows when it last ran.
  //
  // Hanging up mid-answer waits: the reply is still being written and the
  // transcript would be a half sentence, so the distillation is handed to the
  // turn and runs when it lands — and reads the thread file then (deferHangup).
  // The event is logged now — it is the hangup that happened now. The marks are
  // read now too: a deferred pass can land after the reader has moved to another
  // book, and annsRef would by then hold that book's marks — the wrong input,
  // and it would push the silent-marks cursor past them.
  const captureHangup = useCallback(() => {
    const c = callRef.current;
    const bookId = bookIdRef.current;
    const home = homeOf(c);
    const { topicId, topicName, fileName, pageIndex } = ctxRef.current;
    if (!c || !bookId || !home) return;
    // A side conversation ended rather than stepped out of still leaves its line
    // on the one it came off — the ✕, Escape, touching the book, closing the
    // reader, opening another book. Every one of those is this, and stepping out
    // is openThread's; between them there is no way to leave an aside that
    // writes nothing.
    //
    // Above the topic check, not below it: the line is part of the conversation,
    // where the log and the distillation below are things a topic owns, and a
    // book can be open without one (the vestibule opens it without entering it).
    if (c.aside) writeAsideReceipt(c);
    if (!topicId) return;
    logEvent(topicId, "call-end", { threadId: c.threadId, book: c.isBook ?? false });
    deferHangup({
      call: c,
      context: { topicId, topicName, bookId, bookName: fileName, pageIndex },
      annotation: annsRef.current.get(c.annotationId),
      annotations: distillAnnotations(),
      readStored: () => getThread(home, c.threadId)?.messages ?? [],
      whenSettled: (threadId, run) => liveTurnsRef.current.whenSettled(threadId, run),
      distill: (pass) => void distillThread(pass),
    });
  }, [annsRef, bookIdRef, homeOf, ctxRef, distillAnnotations, writeAsideReceipt]);

  const close = useCallback(() => dispatch({ type: "closed" }), []);

  // The ✕ is one of several ways out (touching the book, opening another book,
  // closing the reader, Esc): the view goes away, the thread stays on its mark
  // (docs/03). An answer still being written is not interrupted — it finishes
  // into the thread file, and the mark shows it whole when it is next opened.
  // Images pasted but not sent stay on the thread, like the retell itself: this is
  // a way out of the view, not a way to throw the conversation away.
  const hangUp = useCallback(() => {
    captureHangup();
    dispatch({ type: "closed" });
  }, [captureHangup]);

  // Reopen the conversation an aside came off, in the view it was left in: a
  // lesson the reader had shrunk to the corner card so they could read the page
  // comes back as the corner card, not as chat over the page they were reading.
  // False when there was nowhere to go.
  //
  // The parent's history is re-read here rather than taken from anything held
  // alongside, so a line just written to it is in what the reader lands on.
  const openParent = useCallback(
    (c: CallState<M>): boolean => {
      const to = parentOf(c);
      if (!to) return false;
      openThread(
        {
          threadId: to.back.threadId,
          annotationId: to.back.annotationId,
          ...(to.back.isBook ? { isBook: true } : {}),
          view: c.aside?.parentView ?? "chat-main",
          anchor: { x: 0, y: 0 },
        },
        to.parent.messages,
      );
      return true;
    },
    [openThread, parentOf],
  );

  // Back to the lesson.
  //
  // The line goes on first, before the parent is read: read first and the
  // receipt would only appear the next time the lesson was opened. openThread
  // writes it for every other way out and finds it already there, so this is not
  // a second one.
  const returnFromAside = useCallback(() => {
    const c = callRef.current;
    if (!c?.aside) return;
    writeAsideReceipt(c);
    if (openParent(c)) return;
    // The conversation this hangs off was deleted, here or on another device.
    // There is nowhere to go back to, so this becomes the ordinary way out.
    pushToast("warn", "The conversation this came off is gone.");
    hangUp();
  }, [hangUp, openParent, pushToast, writeAsideReceipt]);

  // Touching the book dismisses the bubble / chat corner card (docs/03).
  // chat-main is not dismissable this way (CallView covers the reader). AI-pen
  // draws and mark clicks fire this on pointerdown, then re-open on save/select.
  // A reply in flight is no reason to hold the bubble open: it keeps writing and
  // lands in the thread either way.
  //
  // This is a hangup, not a lesser dismissal: the conversation is over either
  // way, so it does the same bookkeeping the ✕ does. On a tablet it is the exit
  // that actually gets used.
  //
  // Except under the lesson (docs/09). With a book-level conversation live the
  // reader may read, scroll and mark the page without ending it, so the pen no
  // longer reaches its bubble through a hangup: what it draws becomes an aside
  // of the lesson, and the `opened` that carries it replaces the call directly
  // (App.tsx: onSaveAnnotations). A mark tapped while the lesson is up replaces
  // it the same way, which is what the trace list and the top-bar button have
  // always done.
  const dismissOnPaneTouch = useCallback(() => {
    if (callRef.current?.isBook) return;
    if (callViewRef.current === "bubble" || callViewRef.current === "chat-pip") hangUp();
  }, [hangUp]);

  // The AI-pen mark on the page hosting each of these conversations, where there
  // is one. A mark is its conversation's only door, so a mark left behind by a
  // deleted thread opens nothing — which is the same pairing, read from the
  // other end, that takes a thread with its mark. Which marks that pairing
  // reaches, and why a mark drawn on a reply is not one of them, is
  // reading/chat-marks.ts's.
  const marksOf = useCallback(
    (threadIds: readonly string[]): string[] => hostMarkIds(annsRef.current.values(), threadIds),
    [annsRef],
  );

  // Everything this hook keys by thread id, let go for a conversation that has
  // gone: the turn writing into it, the images staged for it, the question
  // remembered for its receipt. The delete itself is one call on the store,
  // which takes the asides off the thread with it (platform/app/threads.ts).
  // Answers with every id that went.
  //
  // The store names none when it never held the thread — the book's threads file
  // failed to load and the reader was told so (session/open-book.ts) — and a
  // turn started before that still has to be stopped, so the named thread is in
  // the answer either way. Both delete paths come through here, so neither can
  // have that guard while the other does not.
  const releaseThreads = useCallback(
    (bookId: string, threadId: string): string[] => {
      const removed = deleteThreadTree(bookId, threadId);
      const gone = removed.length > 0 ? removed : [threadId];
      const topicId = ctxRef.current.topicId;
      for (const id of gone) {
        // The one close that does stop the turn: the conversation it would land
        // in is being thrown away.
        liveTurnsRef.current.stop(id)?.durable?.stop();
        // Nothing is left to send them to, and nothing left to report about
        // them: a remembered question would otherwise leave a chip pointing at a
        // conversation that has just gone.
        pendingRef.current.clear(id);
        firstAskRef.current.delete(id);
        void deleteThreadImages(id).catch((e) =>
          console.warn("failed to delete a deleted thread's images", id, e),
        );
        if (topicId) logEvent(topicId, "thread-delete", { threadId: id, book: false });
      }
      return gone;
    },
    [ctxRef],
  );

  // Where the reader lands when the conversation on screen has been deleted: back
  // in the one it came off, if it was a side conversation and that one survived —
  // that one was never what they threw away — and otherwise out of the call. No
  // receipt: the retell is being discarded, and there is nothing left to report.
  const closeAfterDelete = useCallback(
    (c: CallState<M>) => {
      if (c.aside && openParent(c)) return;
      dispatch({ type: "closed" });
    },
    [openParent],
  );

  // Delete the open conversation and the asides off it. Destructive and confirmed
  // at the button (DeleteThreadButton's two-step). Removes the threads from the
  // book's threads file and, for each that a mark on the page hosts, that mark
  // too (the highlight and its trace-list entry disappear); the book-level
  // thread has no mark of its own, but an aside drawn on the page while it ran
  // does. Marks drawn on the replies stay: they are the reader's on the book,
  // not the conversation's (reading/chat-marks.ts: hostMarkIds). Both
  // removals are in-file rewrites, so per-file LWW sync carries them to other
  // devices. Unlike a hangup this does not distill — the retell is being thrown
  // away — and anything already distilled from it stays.
  const deleteOpenThread = useCallback(() => {
    const c = callRef.current;
    const home = homeOf(c);
    if (!c || !home) return;
    for (const mark of marksOf(releaseThreads(home, c.threadId))) removeMark(mark);
    closeAfterDelete(c);
  }, [homeOf, closeAfterDelete, marksOf, releaseThreads, removeMark]);

  // The other end of the same pairing: the mark is being deleted from the trace
  // list, so its conversation goes with it, and so do the asides off that
  // conversation. A conversation open on any of them goes too — leaving the
  // bubble on screen over a mark that is gone reads as a bug even when it is
  // not, and one left open on a record that has been deleted has nowhere to
  // write.
  //
  // The mark that started this is the shell's to remove, being mid-deletion
  // there; a mark on any other thread this took is left pointing at nothing, so
  // it goes from here.
  const dropThread = useCallback(
    (annotationId: string, threadId: string | undefined) => {
      // A mark and its conversation are the document's, and the trace list
      // this came from is the document's list.
      const docId = docIdRef.current;
      const gone = docId && threadId ? releaseThreads(docId, threadId) : [];
      const open = callRef.current;
      // Matched by id, not only by mark: a side conversation pulled out of a
      // reply carries no mark of its own and the mark test would not reach it.
      if (open && gone.includes(open.threadId)) closeAfterDelete(open);
      else dispatch({ type: "closed-with-mark", annotationId });
      for (const mark of marksOf(gone)) if (mark !== annotationId) removeMark(mark);
    },
    [docIdRef, closeAfterDelete, marksOf, releaseThreads, removeMark],
  );

  const discardStagedImages = useCallback(() => pendingRef.current.clearAll(), []);
  const showChat = useCallback(() => dispatch({ type: "chat-opened" }), []);
  const showReading = useCallback(() => dispatch({ type: "reading-uncovered" }), []);
  const current = useCallback(() => callRef.current, []);
  const isAnswering = useCallback((threadId: string) => liveTurnsRef.current.has(threadId), []);
  const view = useCallback(() => callViewRef.current, []);

  return {
    call,
    current,
    view,
    openThread,
    reopenThread,
    ensureAsideRecord,
    openChatAside,
    returnFromAside,
    isAnswering,
    send,
    retry,
    stop,
    focusChapter,
    setFocusChapter,
    showChat,
    showReading,
    hangUp,
    dismissOnPaneTouch,
    deleteOpenThread,
    dropThread,
    captureHangup,
    close,
    discardStagedImages,
    pendingImages,
    imageHint,
    stageImage,
    noteImageHint,
    removePendingImage,
  };
}
