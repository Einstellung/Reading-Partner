import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  isPageMark,
  type Annotation,
  type MarkPen,
  type ReaderSelection,
  type ViewInstance,
  type ViewState,
  type ViewStats,
} from "./platform/app/reader-contract";
import { documentShape, type Fulltext } from "./fulltext";
import Sidebar, { type SidebarTab } from "./ui/components/reader/sidebar/Sidebar";
import {
  browserPrefStore,
  closesOnNavigate,
  columnLayoutNow,
  readSidebarOpen,
  writeSidebarOpen,
} from "./ui/components/reader/sidebar/sidebar-column";
import { useSidebarColumn } from "./ui/components/reader/sidebar/useSidebarColumn";
import { HIGHLIGHT_COLOR } from "./platform/app/annotations";
import {
  createTopic,
  listTopics,
  markOpened,
  mostRecentlyOpened,
  onFiledElsewhere,
  type FileRef,
  type Topic,
} from "./platform/app/topics";
import { getThread, type ThreadMessage } from "./platform/app/threads";
import { DEFAULT_SETTINGS, type Settings } from "./platform/app/settings";
import { buildGlossary } from "./voice";
import { defaultModelTakesImages } from "./ai";
import { prepKind, type Citation } from "./reading/prep";
import { usePrep } from "./reading/prep/papers/use-prep";
import { usePrepTrigger } from "./reading/session/use-prep-trigger";
import { useChapterSpine } from "./reading/prep/chapters/use-chapter-spine";
import type { HomeScreen } from "./ui/components/base/shell-nav";
import { Vestibule } from "./ui/components/shelf/Vestibule";
import { startDistillSweeps } from "./memory";
import { logEvent } from "./platform/app/events";
import { prewarmPdfiumEngine } from "./reading/engine/engine-singleton";
import { displaySource, readLibraryBook, type BookFormat } from "./platform/app/library";
import { listSupplements, type SupplementRef } from "./platform/app/supplements";
import { openFailureText } from "./reading/engine/open-failure";
import {
  CitationContext,
  FigureContext,
  PrepSlugContext,
  QuoteCheckContext,
  type FigureHost,
  type QuoteCheck,
} from "./ui/components/markdown/Markdown";
import {
  findFigureById,
  renderFigure,
  type Figure,
  type FiguresIndex,
} from "./reading/figures";
import BookPane from "./ui/components/reader/BookPane";
import { useReadingFocus } from "./ui/components/reader/use-reading-focus";
import PhoneSelection from "./ui/components/phone/reader/PhoneSelection";
import type { ScreenFrame } from "./ui/components/phone/reader/PhonePopup";
import PrepPanel from "./ui/components/reader/PrepPanel";
import { readerChromeClass, useReaderChrome } from "./ui/components/reader/use-reader-chrome";
import { toggleReaderPanel } from "./ui/components/reader/reader-panel-transition";
import { overlayLayerOpen } from "./ui/components/base/overlay-layer";
import { inertWhen } from "./ui/components/base/presence";
import {
  beginBookOpen,
  closeBookToCover,
  flushBookOpen,
  type BookOpening,
} from "./ui/components/reader/book-flight/flight";
import { useFirstScreenHold } from "./ui/components/reader/first-screen";
import { createOpeningGate } from "./ui/components/reader/opening-gate";
import ReaderTopBar from "./ui/components/reader/ReaderTopBar";
import { AudiobookStage, useAudiobookController } from "./ui/components/audiobook";
import { IconHeadphones } from "./ui/components/audiobook/icons";
import { useReaderZoomKeys } from "./ui/components/reader/reader-zoom-keys";
import { escapeTarget } from "./ui/components/reader/escape";
import { readerTool } from "./ui/components/reader/reader-tool";
import AnnotationPopup from "./ui/components/reader/AnnotationPopup";
import CallBubble from "./ui/components/chat/call/CallBubble";
import CallView from "./ui/components/chat/call/CallView";
import { KeyboardShell } from "./ui/components/common/KeyboardShell";
import VoiceModelGate from "./ui/components/common/VoiceModelGate";
import BookPrepGate from "./ui/components/common/BookPrepGate";
import { useBookPrepStatus } from "./ui/components/common/use-book-prep";
import DevRadioLab from "./ui/components/common/DevRadioLab";
import type { ChatMarkHost } from "./ui/components/chat/ChatMarkLayer";
import ReadingPipCard from "./ui/components/chat/call/ReadingPipCard";
import ChatPipCard from "./ui/components/chat/call/ChatPipCard";
import SettingsDialog from "./ui/components/SettingsDialog";
import SettingsView from "./ui/components/SettingsView";
import { isBookLesson, levelGate, toolInCall, type CallRow } from "./reading/turn/call-state";
import { asideReturnable } from "./reading/aside";
import { markExcerpt } from "./reading/turn/reopen";
import { asideIntents, bookTextNotice, bookTextState, openingIntents } from "./reading/intents";
import type { ReadingTurnContext } from "./reading/desk";
import { enterBookLesson, registerLessonDoor, resolveBookThread } from "./reading/session/lesson-entry";
import { bookPrep } from "./reading/session/book-prep";
import { closeBook } from "./reading/session/close-book";
import { useCall } from "./reading/session/use-call";
import { readingTurnContext } from "./reading/session/turn-context";
import { useMarkDoors } from "./reading/session/use-mark-doors";
import { AI_PEN_COLOR, useMarks } from "./reading/session/use-marks";
import { openBook, switchDocument } from "./reading/session/open-book";
import {
  citationLogDetail,
  citationSources,
  createQuoteCheck,
  quoteSearchText,
  routeCitation,
} from "./reading/session/citations";
import { createPasteHandler, systemImageReader } from "./reading/session/paste-images";
import { runStartupRepairs } from "./reading/session/startup-repairs";
import { importPickedBook } from "./reading/session/import-book";
import { BookNotHere, resolveBookSource, topicForOpen } from "./reading/session/open-file";
import { fileSharedBook, watchSharedBooks } from "./reading/session/shared-file";
import type { ReaderShell } from "./reading/session/shell";
import { keepReadingPosition } from "./reading/reading-position";
import { browserLayoutStore, writeBookLayout } from "./reading/session/layout-pref";
import { Button } from "./ui/components/ui/button";
import { OVERLAY_Z } from "./ui/components/ui/overlay";
import LibraryScreen from "./ui/components/library/LibraryScreen";
import Toast, { useToasts } from "./ui/components/common/Toast";
import { LicenseGate } from "./ui/components/license/LicenseGate";
import { licenseGate } from "./platform/license";
import TranslateStatus from "./ui/components/reader/TranslateStatus";
import AppSidebar, { ShellSidebarToggle } from "./ui/components/common/AppSidebar";
import { toggleShellSidebar as moveShellSidebar } from "./ui/components/base/shell-motion";
import { BAR_PILL } from "./ui/components/base/chrome";
import { LumenTop } from "./ui/components/companion/LumenTop";
import { useHomeLumenSlots, type HomeRecapTarget } from "./ui/components/companion/home-lumen";
import { useRecapJobs } from "./ui/components/common/useRecapJobs";
import {
  SHEET_CLASS,
  SHEET_UPDATE_ALONE,
  SHEET_UPDATE_BESIDE_CALL,
  SHEET_UPDATE_CLASS,
  useShellSheet,
} from "./ui/components/base/shell-sheet";
import { boxCardGesture, withLessonBoxCards } from "./ui/components/companion/box-timeline";
import { followBoxIntake } from "./ui/components/companion/box-follow";
import { leaveDoor } from "./ui/components/companion/door-leave";
import type { BoxItem } from "./box/types";
import { threadHome } from "./reading/session/documents";
import { lessonBoxCitation } from "./ui/components/companion/box-jump";
import { useBoxItems } from "./ui/components/companion/use-box-items";
import { useChatBox } from "./ui/components/companion/use-chat-box";
import { visibleReaderVoiceConversation } from "./ui/components/companion/voice-destination";
import { useCornerLift } from "./ui/components/companion/use-corner-lift";
import { ComposerSlotContext } from "./ui/components/chat/call/composer-slot";
import { useExperimentGates } from "./ui/components/common/use-experiment";
import {
  readSidebarCollapsed,
  writeSidebarCollapsed,
} from "./ui/components/base/shell-sidebar";
import { activeNavFor, screenForNav } from "./ui/components/base/shell-nav";
import { shellPlaces } from "./ui/components/base/places";
import { registerPlaces } from "./desk";
import { useShellBootstrap } from "./ui/components/common/useShellBootstrap";
import { useBackgroundServices } from "./ui/components/common/useBackgroundServices";
import { startAppUpdate, useAppUpdate } from "./ui/components/common/useAppUpdate";
import UpdateEntry from "./ui/components/common/UpdateEntry";
import { clearScrollMemory } from "./ui/components/common/scroll-memory";
import type { Annotation as PopupAnnotation, ToolType } from "./ui/components/reader/types";
import type { PendingImage } from "./ui/components/chat/types";
import {
  chatGlance,
  nextCardId,
  rehydrateMessage,
  type CardAction,
  type ChatPart,
} from "./ui/components/chat/chatParts";
import { CardRegistryProvider } from "./ui/components/CardRegistryProvider";
import { useT } from "./i18n";
import { alreadyInLine } from "./ui/components/shelf/move-to";

// Cap on images attached to one chat turn (docs/03: paste screenshots to ask).
// Per conversation, like the staging list itself.
const MAX_PENDING_IMAGES = 3;

// Display message. Unlike the persisted ThreadMessage (which stores images as
// on-disk filenames), the display form carries the image bytes as base64 so a
// bubble can render them directly; App loads them from disk on thread open.
// Everything the session itself reads or writes is in CallRow; what is left here
// is the render layer's own (chatParts.ts), which the domain never touches.
interface CallMessage extends CallRow {
  // The durable parts of the row (chatParts.ts). Present on rows that carry a
  // card — a recorded retell decision — and absent on plain prose, which
  // renders from `text`.
  parts?: ChatPart[];
}

// Persisted thread messages -> display messages. Image bytes are loaded
// separately (hydrateThreadImages), so images start absent here. Stored parts
// come back as render parts (rehydrateMessage), so a retell decision card is
// still there when the conversation is reopened days later.

function toDisplayMessages(msgs: ThreadMessage[]): CallMessage[] {
  return msgs.map(rehydrateMessage);
}

// The lesson over the book, under the reader's bar, which stays above the
// lesson (use-reader-chrome.ts, overLesson) as the way back to the page and its
// pens. The strip the bar floats over is the lesson's ground.
// Full-window lesson stage over the book. The reader shell runs full-bleed
// without outer p-safe, so the cover clears the top-safe h-14 bar and carries
// its own safe-area padding (matching CallView's pb-after-safe-6).
const LESSON_COVER_CLASS = "absolute inset-0 bg-chat-surface pt-safe-offset-14 pr-safe pb-safe pl-safe";

export default function App() {
  const t = useT();
  // The reader pane's DOM container: anchor fallbacks measure against it, and
  // its capture-phase pointer handlers implement pen-lift tracking + the
  // touch-the-book dismissal (the engine lives in the same document now).
  const readerPaneRef = useRef<HTMLDivElement>(null);
  // Opening a book from its cover (reader/book-flight/flight.ts): the flight
  // starts on the press, and the reader is put up under it when the session
  // first names the book. The gate says which book is being opened from which
  // cover.
  const bookOpeningRef = useRef<BookOpening | null>(null);
  const [openingGate] = useState(() =>
    createOpeningGate(
      (_path, name) => {
        const opening = bookOpeningRef.current;
        bookOpeningRef.current = null;
        if (opening) opening.commit(() => setTitle(name));
        else setTitle(name);
      },
      (name) => setTitle(name),
    ),
  );
  const readerBarRef = useRef<HTMLElement>(null);
  const viewRef = useRef<ViewInstance | null>(null);
  // Whether a transient AI-cited-quote overlay is showing, so Escape can dismiss
  // it before it falls through to closing the call.
  const [quoteHlActive, setQuoteHlActive] = useState(false);
  // The reading session's two identities (docs/67, reading/session/documents.ts).
  // `bookId` is the book the session belongs to: its conversation, its prep, its
  // event log, its outline. `docId` is the bytes on screen, which is the book or
  // one of its supplements. Both null in the library.
  const bookIdRef = useRef<string | null>(null);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const docIdRef = useRef<string | null>(null);
  // The name of the document on screen, for the handlers that have to name it in
  // a sentence and must stay stable across renders (the reader pane is memoized
  // on prop identity), and the book's own name, which the Outline's book row and
  // the way back from a supplement both need.
  const docNameRef = useRef("");
  const [bookTitle, setBookTitle] = useState("");
  // The book's supplements, and the same list as a ref for the turn assembly.
  const [supplements, setSupplements] = useState<SupplementRef[]>([]);
  const supplementsRef = useRef<readonly SupplementRef[]>([]);
  supplementsRef.current = supplements;
  // Which document is on screen, as something that renders: the Outline lights
  // the row the reader is in. A ref cannot do that.
  const [docId, setDocId] = useState<string | null>(null);

  // The current book's full text, extracted fire-and-forget on open. A call's
  // context assembly awaits this so the AI can see the page even if extraction
  // is still finishing; null once resolved when the book has no text layer.
  const currentFulltextRef = useRef<Promise<Fulltext | null> | null>(null);
  // The current book's figure index (M9), extracted fire-and-forget on open like
  // the full text. The ref is awaited during context assembly; `figures` mirrors
  // the resolved list for the inline-card host.
  const currentFiguresRef = useRef<Promise<FiguresIndex | null> | null>(null);
  // The open book's bytes, kept for figure rasterization (M9). renderFigure
  // copies before handing to pdf.js, so sharing this reference is safe.
  const bufferRef = useRef<ArrayBuffer | null>(null);
  // Mirror of the resolved figure list for the stable onCitation callback.
  const figuresRef = useRef<Figure[]>([]);
  // Refs the session and the two panels read at call time, so their callbacks
  // keep a stable identity (avoids dependency churn).
  const settingsRef = useRef<Settings>({ ...DEFAULT_SETTINGS });
  const ctxRef = useRef<ReadingTurnContext>({
    topicId: null,
    topicName: "",
    fileName: "",
    pageLabel: null,
    pageIndex: null,
    files: [],
  });
  // Event-log instrumentation (M8). Dwell: the page being read and when it was
  // entered. lastCallThread: the thread a call-start was last logged for.
  const pageDwellRef = useRef<{ page: number; since: number } | null>(null);
  const lastCallThreadRef = useRef<string | null>(null);
  // Guards the one-time startup repairs so StrictMode's double effect run
  // doesn't start them twice.
  const repairsRan = useRef(false);

  // Null until the library has been read. Not [] — an empty array is a shelf
  // with nothing on it, which is what the vestibule would announce to a user who
  // has twenty books, a moment before their most recent one appears in its place.
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);

  // The launch layer in front of the library, only meaningful when not in the
  // reader.
  const [homeScreen, setHomeScreen] = useState<HomeScreen>("vestibule");

  // The open book: bytes + saved state for EmbedReaderPane; null in the library.
  const [embedDoc, setEmbedDoc] = useState<{
    docId: string;
    name: string;
    format: BookFormat;
    buffer: ArrayBuffer;
    annotations: Annotation[];
    viewState: ViewState | null;
  } | null>(null);

  // A finger's selection on the page (docs/82), with the reader pane's box as it
  // was when the view reported it: the handles and Highlight / Ask are the
  // phone's, drawn over the pane.
  const [fingerSel, setFingerSel] = useState<{ selection: ReaderSelection; frame: ScreenFrame } | null>(null);
  const onFingerSelection = useCallback((selection: ReaderSelection | null) => {
    const box = readerPaneRef.current?.getBoundingClientRect();
    setFingerSel(
      selection && box
        ? { selection, frame: { top: box.top, bottom: box.bottom, left: box.left, right: box.right } }
        : null,
    );
  }, []);
  // A new book starts with nothing selected.
  useEffect(() => setFingerSel(null), [embedDoc]);

  const [stats, setStats] = useState<ViewStats | null>(null);
  // Where the reader is, for a turn at the door assembled between renders.
  const statsRef = useRef<ViewStats | null>(null);
  statsRef.current = stats;
  const [title, setTitle] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [pickedTool, setPickedTool] = useState<ToolType>("none");
  const [viewReady, setViewReady] = useState(false);
  // A new book's pane is held invisible until its first screen is painted, then
  // faded in whole (first-screen.ts).
  useFirstScreenHold(readerPaneRef, embedDoc?.docId ?? null, viewReady);
  const [readerCallTarget, setReaderCallTarget] = useState<HTMLDivElement | null>(null);
  // The reader's left panel: a drawer below `lg`, a column beside the page at
  // and above it (docs/54). Which form is on screen is CSS; App holds the open
  // state, and the two rules that depend on the form come from
  // sidebar-column.ts.
  //
  // A drawer opens shut, always: it covers the book, so a remembered one would
  // greet the reader with a dimmed page (docs: iPad adaptation). A column is
  // remembered per device, because it is a layout the reader chose and it costs
  // the page nothing to keep.
  const sidebarColumn = useSidebarColumn();
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    readSidebarOpen(browserPrefStore(window), columnLayoutNow(window)),
  );
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("outline");

  // The shell sidebar's own collapsed state (docs/51), the same kind of
  // per-device preference and read the same way: synchronously at the first
  // render, so the shell never paints the labelled column and then narrows it.
  // Below `lg` it decides nothing — the sidebar is the rail either way — so it
  // is kept as the reader left it and is there again on the next wide screen.
  const [shellSidebarCollapsed, setShellSidebarCollapsed] = useState(() =>
    readSidebarCollapsed(browserPrefStore(window)),
  );
  // Settings › Experiments (platform/experiments): whether this device draws
  // the companion. Off hides it; nothing behind it is stopped.
  const gates = useExperimentGates();
  const companionShown = gates.companion;
  const isEpub = embedDoc?.format === "epub";
  const audiobookEnabled = gates.audiobook && isEpub;
  // The box's open items, drawn as cards in the book's lesson after the passage
  // brought in (companion/box-timeline.ts withLessonBoxCards).
  const lessonBox = useBoxItems();
  const lessonBoxRef = useRef(lessonBox);
  lessonBoxRef.current = lessonBox;

  // The width changes in one step and the sheet is carried by a transform
  // (base/shell-motion.ts).
  const toggleShellSidebar = useCallback(() => {
    moveShellSidebar(() =>
      setShellSidebarCollapsed((collapsed) => {
        writeSidebarCollapsed(browserPrefStore(window), !collapsed);
        return !collapsed;
      }),
    );
  }, []);

  // Crossing the breakpoint re-decides the panel. Widening into a column adopts
  // whatever this device last chose; narrowing back into a drawer shuts it,
  // because the same panel that was standing beside the page is now lying on
  // top of it.
  useEffect(() => {
    setSidebarOpen(sidebarColumn ? readSidebarOpen(browserPrefStore(window), true) : false);
  }, [sidebarColumn]);

  // Only the column is written down. The drawer's state is this session's.
  useEffect(() => {
    if (sidebarColumn) writeSidebarOpen(browserPrefStore(window), sidebarOpen);
  }, [sidebarColumn, sidebarOpen]);
  // The current book's extracted text (M6 AI context) and outline (Sidebar).
  // Set from openInReader once ensureFulltext resolves; see the comment there.
  const [fulltext, setFulltext] = useState<Fulltext | null>(null);
  const [fulltextPending, setFulltextPending] = useState(false);
  // The book's own text, which is where its outline is. Kept past a document
  // switch: the Outline sidebar draws the book's chapters while a supplement is
  // on screen, and that is how the reader gets back to the book (docs/67).
  const [bookFulltext, setBookFulltext] = useState<Fulltext | null>(null);
  const [bookFulltextPending, setBookFulltextPending] = useState(false);
  // Resolved figure list for the current book (M9), feeding the inline [fig:N]
  // card host and empty until extraction finishes.
  const [figures, setFigures] = useState<Figure[]>([]);
  // Settings is a screen of the shell, not something laid over it (docs/51):
  // the sidebar stays, and its Settings row is the lit one. The reader has no
  // sidebar, so there it keeps the full-screen dialog it always had.
  const settingsShowing = homeScreen === "settings";
  // Where Lumen stands on Today's hero (companion/home-lumen.ts).
  const homeLumen = useHomeLumenSlots();
  const [doorOpen, setDoorOpen] = useState(false);
  const [readerSettings, setReaderSettings] = useState(false);
  // Where Escape and Done put the reader back. A ref, not state: nothing
  // renders it, and writing it must not re-render the screen it is leaving.
  const screenBeforeSettings = useRef<HomeScreen>("vestibule");
  // Failure messages (save/load/network errors) live here, not in `status` —
  // `status` is reserved for transient reader progress ("Rendering…").
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();
  // Everything both shells start up the same way: the two settings files, the
  // provider list, the sync-health verdict, and the store error hooks.
  const {
    settings,
    applySettings,
    device,
    applyDevice,
    configured,

    syncReport,
  } = useShellBootstrap({ settingsOpen: settingsShowing || readerSettings, pushToast });
  // A downloaded desktop update, drawn as a row in the sidebar (docs/76).
  const appUpdateState = useAppUpdate();


  // Prewarm the PDFium engine so the wasm is compiled before the first book
  // open, not on its critical path.
  useEffect(() => {
    prewarmPdfiumEngine();
  }, []);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    ctxRef.current = readingTurnContext(activeTopic, title ?? "", stats);
  });

  // Lesson prep (docs/09): the panel's state and every callback that serves it.
  // Called here so its effect — the scheduler following the reader — keeps
  // firing among the shell's own, and it reads the open book through the
  // shell's refs.
  const {
    snapshot: prepSnap,
    panel: prepPanelProps,
    pipelineRef,
    start: startPaperPrep,
    setSelectedSlug: setSelectedPrepSlug,
    reset: resetPrep,
    resume: resumePrep,
  } = usePrep({
    stats,
    bookIdRef,
    ctxRef,
    currentFulltextRef,
    pushToast,
  });

  // Page-navigation events, with the dwell time on the page being left. The
  // ref makes this idempotent under StrictMode's double effect runs.
  useEffect(() => {
    if (!stats) return;
    const page = stats.pageIndex + 1;
    const prev = pageDwellRef.current;
    if (prev?.page === page) return;
    const now = Date.now();
    const topicId = ctxRef.current.topicId;
    if (prev && topicId) {
      logEvent(topicId, "page-nav", { from: prev.page, to: page, dwellMs: now - prev.since });
    }
    pageDwellRef.current = { page, since: now };
  }, [stats]);

  const activeTopic = useMemo(
    () => topics?.find((t) => t.id === activeTopicId) ?? null,
    [topics, activeTopicId],
  );

  // Voice-input enrichment for the chat composer (docs/15): the STT cleanup pass
  // anchors on the current book's title + outline as a glossary. The mic itself
  // and its cleanup model are the composer's own defaults.
  const callVoice = useMemo(
    () => ({ glossary: buildGlossary({ title, outline: fulltext?.outline }) }),
    [title, fulltext],
  );

  const refreshTopics = useCallback(async () => {
    setTopics(await listTopics());
  }, []);

  useEffect(() => {
    // A read that failed still settles the shelf: the vestibule holds a
    // placeholder until this answers, and a placeholder waiting on a read that
    // already gave up never goes away.
    refreshTopics().catch(() => setTopics([]));
  }, [refreshTopics]);

  // The repairs that run once on the way up
  // (reading/session/startup-repairs.ts), in the background. The ref makes it
  // once: StrictMode runs this effect twice.
  useEffect(() => {
    if (repairsRan.current) return;
    repairsRan.current = true;
    void runStartupRepairs().then((changed) => {
      if (changed) return refreshTopics().catch(() => {});
    });
  }, [refreshTopics]);

  // The background services both shells start (useBackgroundServices.ts). A
  // pull that rewrites the shelf's files redraws it.
  const onShelfPulled = useCallback(() => {
    refreshTopics().catch(() => {});
  }, [refreshTopics]);
  useBackgroundServices({ form: "desktop", settingsRef, onShelfPulled });

  // The reader moved. Layout stays on this device (localStorage) so paged flip
  // on an iPad never switches a Mac/PC into a horizontal strip; the synced
  // reading position carries only page/offset/scale/cfi.
  const persist = useCallback((state: ViewState) => {
    const docId = docIdRef.current;
    if (!docId) return;
    if (state.layout) writeBookLayout(browserLayoutStore(), docId, state.layout);
    const { layout: _layout, ...synced } = state;
    keepReadingPosition(docId, synced);
  }, []);

  // The marks on the book (docs/02): the map every callback reads, the drawer's
  // list, the annotation editor, and the writes that keep the three in
  // agreement. Called before the conversation, which reads the map; what a mark
  // is a door into is the other half, below the call (use-mark-doors.ts).
  const marks = useMarks({ viewRef, docIdRef });
  const {
    annsRef,
    asideFramingFor,
    distillAnnotations,
    onDeleteAnnotations,
    onPanePointerUp,
    patchAnnotation,
    popup,
    removeAnnotation,
    selectedAnnId,
    setPopup,
    setSelectedAnnId,
    showMarks,
    traceAnns,
  } = marks;

  // The conversation about the book (docs/03): the open call, the turns running
  // on its threads, the images staged for its next send, and every way in and
  // out of it. Two shapes stay this file's — a chat row, whose parts are the
  // render layer's protocol, and a staged image — so the session is handed the
  // four one-line constructors below instead of the types.
  // Reopening a side conversation from its receipt chip. Held in a ref because
  // the card dispatcher is a prop of both chat surfaces and is
  // written above the callback it reaches, so reading it late keeps its identity
  // stable and its declaration where it belongs.
  const openAsideThreadRef = useRef<(threadId: string) => void>(() => {});
  // Same reason, for the switch between the book and a supplement: a clicked
  // citation may name one, and onCitation is written above the door.
  const openDocumentRef = useRef<(id: string, name: string) => Promise<void>>(async () => {});
  // And for opening a book from the shelf, which a receipt in the conversation
  // may point at: the shelf is read further down than onCardAction is written.
  const openBookRef = useRef<(bookId: string) => Promise<void>>(async () => {});
  const audiobook = useAudiobookController({
    enabled: gates.audiobook,
    isEpub,
    bookId: activeBookId,
    bookTitle: title ?? docNameRef.current ?? "",
    onNavigatePage: (page) => {
      void (async () => {
        if (docIdRef.current && bookIdRef.current && docIdRef.current !== bookIdRef.current) {
          await backToBook();
        }
        viewRef.current?.navigate({ pageIndex: Math.max(0, page - 1) });
      })();
    },
    onToast: pushToast,
  });
  const audiobookDeskRef = useRef(audiobook.deskConfig);
  audiobookDeskRef.current = audiobook.deskConfig;
  const {
    call,
    captureHangup,
    close: closeCall,
    current: currentCall,
    discardStagedImages,
    dismissOnPaneTouch,
    dropThread,
    ensureAsideRecord,
    hangUp: endCall,
    imageHint,
    isAnswering,
    noteImageHint,
    openChatAside,
    openThread: openThreadCall,
    reopenThread: reopenThreadCall,
    pendingImages,
    removePendingImage,
    retry: retryCall,
    returnFromAside,
    send: sendCallMessage,
    showChat: showChatMain,
    showReading: swapToReading,
    stageImage,
    stop: stopTurn,
    focusChapter,
    setFocusChapter,
  } = useCall<CallMessage, PendingImage>({
    annsRef,
    bookIdRef,
    docIdRef,
    supplementsRef,
    audiobookRef: audiobookDeskRef,
    onSupplement: () => void refreshSupplements(),
    onSupplementGone: (hash) => {
      // The document is about to be deleted: if it is the one on screen, the
      // reader goes back to the book before its bytes go (docs/67).
      if (docIdRef.current === hash) void backToBook();
    },
    bufferRef,
    ctxRef,
    currentFiguresRef,
    currentFulltextRef,
    distillAnnotations,
    pipelineRef,
    pushToast,
    removeMark: removeAnnotation,
    settingsRef,
    toDisplay: toDisplayMessages,
    newRow: (row) => row,
    // The card channel. Card parts are this layer's, so the session is handed
    // the operation rather than the type — the same split as newRow above.
    cards: { id: nextCardId },
    maxImages: MAX_PENDING_IMAGES,
    imageLimitHint: `You can attach up to ${MAX_PENDING_IMAGES} images.`,
    loadingImage: (id) => ({ id, status: "loading" }),
    readyImage: (id, image) => ({ id, status: "ready", data: image.data, mediaType: image.mediaType }),
    sendableImages: (staged) =>
      staged.some((p) => p.status === "loading")
        ? null
        : staged.flatMap((p) => (p.status === "ready" ? [{ data: p.data, mediaType: p.mediaType }] : [])),
  });

  // The Back out of a side conversation and the release of the blackboard are
  // the same question: is the room this one came out of still here
  // (asideReturnable, below). One answer, so the two cannot both be withheld.
  const parentThreadThere = useCallback(
    (parentThreadId: string) => asideReturnable(bookIdRef.current, parentThreadId),
    [],
  );

  // Which of the two controls that open a level are live (docs/03), and the pen
  // the rack acts with once the dim one is taken out of it. Both read the open
  // call, so they sit below it and everything about the tool follows.
  const gate = levelGate(call, parentThreadThere);
  const toolType = toolInCall(pickedTool, call);

  // Apply the tool once the view is initialized (setTool before the engine
  // is ready throws).
  // Sent again on every change of conversation too: the engine can move off
  // the pen on its own (selecting the stroke it just made), and coming back
  // from an aside leaves toolType where it was, so nothing else would resend it.
  const callThreadId = call?.threadId ?? null;
  useEffect(() => {
    if (!viewReady) return;
    viewRef.current?.setTool(readerTool(toolType));
  }, [toolType, viewReady, callThreadId]);

  // Pay down whatever the observations still owe, on a timer and whenever the
  // app comes back (src/memory/observations/arrears.ts). Silent throughout: a sweep that
  // finds nothing owed does nothing, and one that runs a pass shows no UI. The
  // predicate keeps it off a thread whose reply is still being written.
  useEffect(() => startDistillSweeps((threadId) => isAnswering(threadId)), [isAnswering]);

  // Conversation-start events: whenever a call opens on a thread it wasn't
  // already logged for (fresh mark, reopened mark, thread switch).
  useEffect(() => {
    const id = call?.threadId ?? null;
    if (id && id !== lastCallThreadRef.current) {
      const topicId = ctxRef.current.topicId;
      if (topicId) {
        logEvent(topicId, "call-start", {
          threadId: id,
          book: call?.isBook ?? false,
          // Which door a side conversation came in by, and nothing at all when it
          // is not one: how often the reader steps out of a lesson, and out of
          // which of the two, is the measurement this shape was chosen on.
          ...(call?.aside ? { aside: call.aside.from } : {}),
        });
      }
    }
    lastCallThreadRef.current = id;
  }, [call?.threadId, call?.isBook, call?.aside]);

  // A place is kept for as long as a call is open, and hanging up drops every
  // one of them. Switching threads inside an open call replaces the call in
  // place rather than ending it, so the lesson's place survives an aside and the
  // way back to it; swapping to the page and back is not an end either, which is
  // what the memory is for.
  const callOpen = !!call;
  useEffect(() => {
    if (!callOpen) clearScrollMemory();
  }, [callOpen]);

  // A page citation carrying a source quote: confirm the quote against the
  // page's extracted text (fulltext cache), then hand the reader the exact
  // on-page substring to highlight. When the text layer isn't available or the
  // quote isn't found, the reader still shows it as a banner (Tier B).
  const jumpToQuote = useCallback(async (pageIndex: number, quote: string, keepPositionIfVisible?: boolean) => {
    let searchText = quote;
    try {
      searchText = quoteSearchText(await currentFulltextRef.current, pageIndex, quote);
    } catch {
      // Fulltext unavailable — fall through with the model's quote as-is.
    }
    await viewRef.current?.highlightQuote(pageIndex, { searchText, displayText: quote, keepPositionIfVisible });
  }, []);



  // A clicked citation chip in a chat reply. Survey pages jump the reader (and
  // un-cover it when chat is full-window); paper citations open that paper's
  // note in the prep panel (v1: the note, not the paper PDF).
  const onCitation = useCallback((c: Citation) => {
    const topicId = ctxRef.current.topicId;
    if (topicId) logEvent(topicId, "citation-click", citationLogDetail(c));
    const route = routeCitation(c, {
      figures: figuresRef.current,
      supplements: supplementsRef.current,
      papers: pipelineRef.current?.snapshot().state?.papers,
    });
    if (route.kind === "warn") {
      pushToast("warn", route.message);
      return;
    }
    if (route.kind === "page") {
      if (route.quote) void jumpToQuote(route.pageIndex, route.quote, c.kind === "page" && c.keepPositionIfVisible);
      else viewRef.current?.navigate({ pageIndex: route.pageIndex });
    } else if (route.kind === "supplement") {
      // The jump has to wait for the engine to have the new bytes, which is
      // what the await is.
      const { supplement, pageIndex, quote } = route;
      void (async () => {
        if (docIdRef.current !== supplement.hash) {
          await openDocumentRef.current(supplement.hash, supplement.title);
        }
        if (quote) await jumpToQuote(pageIndex, quote);
        else viewRef.current?.navigate({ pageIndex });
      })();
    } else {
      setSelectedPrepSlug(route.slug);
      setSidebarTab("prep");
      setSidebarOpen(true);
    }
    // Chat covering the reader has to get out of the way of the page it just
    // jumped to. A citation tapped in the bubble covers nothing, so it stays.
    swapToReading();
  }, [jumpToQuote, swapToReading, setSelectedPrepSlug, pipelineRef, pushToast]);

  const lessonRows = useMemo(
    () =>
      call && call.isBook && !call.aside
        ? withLessonBoxCards(call.messages, lessonBox.items, lessonBox.titles)
        : (call?.messages ?? []),
    [call, lessonBox],
  );
  const inLesson = isBookLesson(call);
  const lessonCitation = useCallback((item: BoxItem) =>
    inLesson ? lessonBoxCitation(item.origin, docIdRef.current, annsRef.current) : null,
  [annsRef, inLesson]);
  const canFollowBoxItem = useCallback((item: BoxItem) => lessonCitation(item) !== null, [lessonCitation]);
  const callHome = threadHome(call, { bookId: bookIdRef.current, docId: docIdRef.current });
  const chatBox = useChatBox(call && callHome ? {
    key: callHome,
    threadId: call.threadId,
    ensure: () => ensureAsideRecord(call),
  } : undefined, call?.messages ?? [], lessonRows, inLesson ? canFollowBoxItem : undefined);
  const { items: deliveredBoxItems, dismiss: dismissDeliveredBox, tap: deliverBoxItems } = chatBox;
  const onCardAction = useCallback((cardId: string, action: CardAction) => {
    const delivered = boxCardGesture(cardId, action, deliveredBoxItems);
    const box = delivered ?? boxCardGesture(cardId, action, lessonBoxRef.current.items);
    if (box) {
      if (box.kind === "dismiss") {
        dismissDeliveredBox(box.item);
        return;
      }
      const citation = lessonCitation(box.item);
      if (citation) {
        if (!delivered) deliverBoxItems({ ...lessonBoxRef.current, items: [box.item] });
        onCitation(citation);
      } else followBoxIntake(box.item);
      return;
    }
    if (action.kind !== "navigate") return;
    if (action.to === "aside" && action.arg) openAsideThreadRef.current(action.arg);
    if (action.to === "book" && action.arg) void openBookRef.current(action.arg);
  }, [onCitation, deliveredBoxItems, deliverBoxItems, dismissDeliveredBox, lessonCitation]);

  // AI observations are a topic-level thing and show in the topic's sidebar
  // (ui/components/library/topic/ObservationSection.tsx, docs/31); the reader has
  // no copy of them. What is left here is the panel's old refresh signal, which
  // the topic panel subscribes to itself.

  // The chapter-spine half of prep (docs/09): the panel's state and every
  // callback that serves it. It reads the open book through the shell's refs, so
  // what it returns is stable the way it was when this code sat here.
  const {
    snapshot: spineSnap,
    panel: spinePanelProps,
    start: startChapterPrep,
    reset: resetChapterSpine,
    resume: resumeChapterSpine,
  } = useChapterSpine({
    bookIdRef,
    ctxRef,
    currentFulltextRef,
    currentFiguresRef,
    bufferRef,
    annsRef,
    pushToast,
  });

  // The two things that start preparation (docs/09): a mark landing, and the
  // top-bar lecture entry. Which of the two kinds of prep runs is decided per
  // document by the citation density, so this is the only caller that needs to
  // see both halves.
  const {
    onMark: onMarkPrepTrigger,
    onEntry: onEntryPrepTrigger,
    onClose: finalPassPrep,
  } = usePrepTrigger({
    bookIdRef,
    ctxRef,
    currentFulltextRef,
    annsRef,
    startChapters: startChapterPrep,
    startPapers: startPaperPrep,
  });

  // What a mark is a door into (docs/03, docs/09): the stroke that lands and the
  // conversation it starts, the press that reopens one, and the trace-list row
  // that goes to either the page or the room. Below the call because every one
  // of them needs its ways in.
  const {
    deleteTraceAnnotation,
    drawChatMark,
    hasThread,
    onPositionClick,
    onSaveAnnotations,
    highlightSelection,
    askAboutSelection,
    onSetAnnotationPopup,
    onTraceSelect,
    openChatMark,
    openThreadForAnnotation,
  } = useMarkDoors({
    marks,
    viewRef,
    docIdRef,
    bookIdRef,
    readerPaneRef,
    aiPen: toolType === "ai",
    onMarkPrepTrigger,
    setSidebarOpen,
    openThreadCall,
    reopenThreadCall,
    openChatAside,
    currentCall,
    dropThread,
  });

  // What the two sequences below do to the screen and to the shell's refs.
  // Which of them happen, in what order and what is skipped when, is
  // reading/session's (open-book.ts, close-book.ts) — this is only the wiring.
  const readerShell = useMemo<ReaderShell>(
    () => ({
      showStatus: setStatus,
      pushToast,
      closeAnnotationPopup: () => setPopup(null),
      captureHangup,
      closeCall,
      discardStagedImages,
      clearSelectedMark: () => setSelectedAnnId(null),
      resetTool: () => setPickedTool("none"),
      showMarks,
      readerNotReady: () => setViewReady(false),
      takeSession: (bookId) => {
        bookIdRef.current = bookId;
        setActiveBookId(bookId);
      },
      takeDoc: (id, name, buffer) => {
        docIdRef.current = id;
        setDocId(id);
        docNameRef.current = name;
        bufferRef.current = buffer;
      },
      currentDocId: () => docIdRef.current,
      restartDwell: () => {
        pageDwellRef.current = null;
      },
      releaseBook: () => {
        bookIdRef.current = null;
        setActiveBookId(null);
        docIdRef.current = null;
        setDocId(null);
        setSupplements([]);
        setBookTitle("");
        viewRef.current = null;
        pageDwellRef.current = null;
      },
      resetPrep,
      resumePrep,
      resetChapterSpine,
      resumeChapterSpine,
      finalPassPrep,
      trackFulltext: (extraction) => {
        currentFulltextRef.current = extraction;
      },
      trackFigures: (extraction) => {
        currentFiguresRef.current = extraction;
      },
      showFulltext: (ft, pending) => {
        setFulltext(ft);
        setFulltextPending(pending);
      },
      showFigures: (list) => {
        figuresRef.current = list;
        setFigures(list);
      },
      keepBookFulltext: (ft, pending) => {
        setBookFulltext(ft);
        setBookFulltextPending(pending);
      },
      // After the reader itself, if it is still waiting on a cover's flight
      // to be put up (book-flight/flight.ts).
      mountReader: (doc) => {
        flushBookOpen();
        setEmbedDoc(doc);
      },
      unmountReader: () => setEmbedDoc(null),
      // The reader appears here, so this is where it is put up under the
      // cover flying in (reader/book-flight/flight.ts).
      showTitle: (name: string | null) => openingGate.title(name),
    }),
    [
      captureHangup,
      closeCall,
      discardStagedImages,
      finalPassPrep,
      pushToast,
      resetChapterSpine,
      resetPrep,
      resumeChapterSpine,
      resumePrep,
      showMarks,
    ],
  );

  // The book's supplements (docs/67). Read once when the book opens, and again
  // whenever a link the model ingested becomes one — the desk says so through
  // the call host, so nothing here has to watch a directory.
  const refreshSupplements = useCallback(async () => {
    const bookId = bookIdRef.current;
    if (!bookId) {
      setSupplements([]);
      return;
    }
    try {
      const list = await listSupplements(bookId);
      if (bookIdRef.current === bookId) setSupplements(list);
    } catch (e) {
      console.error("failed to read the book's supplements", e);
    }
  }, []);

  const openInReader = useCallback(
    async (bookId: string, name: string, bytes: Uint8Array, page?: number) => {
      setBookTitle(name);
      setSupplements([]);
      await openBook(readerShell, { bookId, name, bytes, ...(page !== undefined ? { page } : {}) });
      await refreshSupplements();
    },
    [readerShell, refreshSupplements],
  );

  // Step to another document inside the session (docs/67): a supplement opened
  // from the Outline, or the book itself when the reader goes back to it. The
  // conversation, the prep run and the chapter spine are the book's and are left
  // exactly as they are — see reading/session/open-book.ts.
  const openDocument = useCallback(
    async (id: string, name: string) => {
      const bookId = bookIdRef.current;
      if (!bookId || docIdRef.current === id) return;
      try {
        const bytes = await readLibraryBook(id);
        if (!bytes) throw new Error("the document is not in the library");
        await switchDocument(readerShell, { bookId, docId: id, name, bytes });
      } catch (e) {
        console.error("failed to open the document", e);
        pushToast("error", t("shell.toast.cantOpenDownloading"));
      }
    },
    [readerShell, pushToast, t],
  );

  openDocumentRef.current = openDocument;

  const openSupplement = useCallback(
    (hash: string) => {
      const found = supplementsRef.current.find((one) => one.hash === hash);
      if (found) void openDocument(hash, found.title);
    },
    [openDocument],
  );

  const backToBook = useCallback(() => {
    const bookId = bookIdRef.current;
    return bookId ? openDocument(bookId, bookTitle) : null;
  }, [openDocument, bookTitle]);


  // Open a topic file. If its book id is known and the library holds the
  // authoritative copy, open straight from the library (the original path may be
  // gone). Otherwise read the original, import a copy into the library, migrate
  // any legacy path-hash-keyed data to the book id, and backfill the id.
  const openFile = useCallback(
    // topicId defaults to the active topic; the vestibule's "Continue reading"
    // passes it explicitly since it opens a book from outside its topic.
    async (file: FileRef, topicId?: string, page?: number) => {
      const tid = topicForOpen(topicId, activeTopicId);
      if (!tid) return;
      openingGate.opening(file.path);
      const opening = beginBookOpen(file.path);
      bookOpeningRef.current = opening;
      // The overlay is drawn on the next frame; the rest of the press (the
      // topic becoming active re-renders the home, the session starts) waits
      // for it.
      await opening.presented;
      // Whichever door was used, the book's topic becomes the active one. The
      // reading session reads its scope off activeTopic (ctxRef above), so a book
      // opened by a door that only named the topic used to run with none at all:
      // no observation tools (soul/self.ts), and no topic for the event log, prep
      // or memory retrieval.
      setActiveTopicId(tid);
      try {
        const { bookId, bytes } = await resolveBookSource(file, tid);
        await openInReader(bookId, file.name, bytes, page);
        await markOpened(tid, file.path);
        await refreshTopics();
      } catch (e) {
        console.error("failed to open file", e);
        pushToast(
          "error",
          e instanceof BookNotHere ? t("shell.toast.cantOpenDownloading") : t("shell.toast.cantOpenFile"),
        );
      } finally {
        if (bookOpeningRef.current === opening) {
          opening.abandon();
          openingGate.cancel();
          bookOpeningRef.current = null;
        }
      }
    },
    [activeTopicId, openInReader, refreshTopics, pushToast, t],
  );

  // Books handed over from outside the app: the iOS share sheet, "Open in" from
  // Files, a download in Safari (reading/session/shared-file.ts). Bound in this
  // shell and not in main.tsx on purpose — the phone shell has no reader and its
  // books channel is off (docs/22), so an iPhone that imported a shared book
  // would strand it in a local library nothing ever carries off the phone.
  useEffect(
    () =>
      watchSharedBooks((url) => {
        // The import belongs to this door now (shared-file.ts); openFile takes
        // the row from there and refreshes the shelf. The bytes are read here,
        // so a sandbox copy the system already swept is said here too.
        void (async () => {
          if (!(await licenseGate.requireImportSlot())) return;
          const filed = await fileSharedBook(url);
          if (filed) await openFile(filed.file, filed.topicId);
        })().catch((e) => {
          console.error("failed to file a shared book", e);
          pushToast("error", t("shell.toast.cantOpenFile"));
        });
      }),
    [openFile, pushToast, t],
  );

  // A book is on one topic, so an add of one another topic lists left it
  // there (platform/app/topics.ts addFile). Whichever door it came in by, it is
  // said here.
  useEffect(
    () => onFiledElsewhere((found) => pushToast("info", alreadyInLine(found.topic.name))),
    [pushToast, t],
  );

  // The desk's door. The book is imported as it is picked, the same as on the
  // phone and the same as one shared in (reading/session/import-book.ts). No
  // upload here: the desk mirrors its books through sync, only the phone pushes
  // one by hand.
  const addFile = useCallback(async () => {
    if (!activeTopicId) return;
    if (!(await licenseGate.requireImportSlot())) return;
    try {
      const filed = await importPickedBook(activeTopicId);
      if (filed.kind === "cancelled") return;
      if (filed.kind === "refused") return pushToast("error", filed.why);
      await refreshTopics();
      const importedName =
        filed.path.split(/[\\/]/).pop()?.replace(/\.(epub|pdf)$/i, "") || filed.path;
      void bookPrep.promptAfterImport(filed.bookId, importedName);
    } catch (e) {
      console.error("failed to import the picked file", e);
      pushToast("error", t("shell.toast.cantReadFile"));
    }
  }, [activeTopicId, refreshTopics, pushToast, t]);

  // The translation that took a document's place, which the reader is moved
  // onto. A supplement is a document of
  // the session the reader is already in: they step onto it without leaving the
  // book (docs/67).
  const reopenReplacement = useCallback(
    (r: { hash: string; path: string; topicId: string | null; bookId?: string | null; title?: string }) => {
      if (r.bookId) {
        void refreshSupplements();
        void openDocument(r.hash, r.title ?? r.path.split("/").pop() ?? r.hash);
        return;
      }
      void openFile(
        { path: r.path, name: r.path.split("/").pop() ?? r.path, addedAt: Date.now(), hash: r.hash },
        r.topicId ?? undefined,
      );
    },
    [refreshSupplements, openDocument, openFile],
  );

  const continueReading = useCallback(() => {
    const recent = mostRecentlyOpened(topics ?? []);
    if (!recent) {
      setHomeScreen("library");
      return;
    }
    void openFile(recent.file, recent.topic.id);
  }, [topics, openFile]);

  // Does the active default model accept images? (Gates a paste up front.)
  const modelTakesImages = useCallback(() => defaultModelTakesImages(settingsRef.current), []);

  // One global paste path, owned here because it belongs to no field: whatever
  // is pasted belongs to the conversation that was open when it was pasted, even
  // if the answer arrives after the reader has moved on. What a paste does to it
  // is reading/session/paste-images.ts.
  useEffect(() => {
    if (!call) return;
    const threadId = call.threadId;
    const handle = createPasteHandler({
      takesImages: modelTakesImages,
      hint: (text) => noteImageHint(threadId, text),
      stage: (produce) => stageImage(threadId, produce),
      readSystemImage: systemImageReader(),
    });
    const onPaste = (e: ClipboardEvent) => void handle(e);
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [call, stageImage, noteImageHint, modelTakesImages]);

  // A receipt row in a conversation's transcript (ui/components/reader/
  // AsideCard.tsx): reopen the side conversation it stands for. This is the only
  // door into one that was pulled out of a reply — it has no mark, so the trace
  // list never holds it — and it is why the receipt is a durable card part.
  const openAsideThread = useCallback(
    (threadId: string) => {
      const bookId = bookIdRef.current;
      const thread = bookId ? getThread(bookId, threadId) : undefined;
      const framing = asideFramingFor(thread);
      if (!thread || !framing.aside) {
        pushToast("warn", t("shell.toast.asideGone"));
        return;
      }
      reopenThreadCall(thread, { view: "chat-main", anchor: { x: 0, y: 0 } });
    },
    [reopenThreadCall, asideFramingFor, pushToast, t],
  );
  openAsideThreadRef.current = openAsideThread;

  // Top-bar AI button: the selection-free entry (docs/03). One persistent
  // book-level thread per book — created on first press, reopened with its
  // history on later presses (and after hangup), the way a mark hosts its
  // thread. It has no anchor, so it never joins the trace list; this button is
  // how it is reached once it has been hung up, and while it is up the button
  // goes dim and the corner card is the door. Opens straight to the main call
  // view, skipping the bubble.
  //
  // Which thread that is comes from the file, not from the cache: see
  // reading/session/book-thread.ts.
  const bookPrepBypassedRef = useRef(true);

  const openGatedAudiobook = useCallback(() => {
    const bookId = bookIdRef.current;
    if (!bookId) return;
    if (
      !bookPrepBypassedRef.current &&
      !bookPrep.requestEntry(bookId, bookTitle || docNameRef.current || "", "audiobook")
    ) {
      return;
    }
    audiobook.openLecture();
  }, [audiobook, bookTitle]);

  const openBookThread = useCallback(() => {
    const bookId = bookIdRef.current;
    if (!bookId) return;
    if (bookPrepBypassedRef.current) {
      onEntryPrepTrigger();
    } else if (!bookPrep.requestEntry(bookId, bookTitle || docNameRef.current || "", "lesson")) {
      return;
    }
    // The book-level classroom: opens the book's persistent thread without
    // scraping or sending a passage off the page. Lumen pressed over the page
    // comes here too (registerLessonDoor below).
    return enterBookLesson(
      { bookId, cancelled: () => bookIdRef.current !== bookId },
      {
        resolveBookThread,
        hasOpenBookCall: () => isBookLesson(currentCall()),
        showOpenCall: () => {
          setPopup(null);
          showChatMain();
        },
        openThread: (thread) => {
          setPopup(null);
          reopenThreadCall(thread, { view: "chat-main", anchor: { x: 0, y: 0 } });
        },
        unreadable: () => pushToast("warn", t("shell.toast.conversationsUnloadable")),
      },
    );
  }, [bookTitle, reopenThreadCall, pushToast, onEntryPrepTrigger, t, currentCall, showChatMain]);

  const closeReader = useCallback(() => {
    closeBookToCover(openingGate.current(), () => closeBook(readerShell, bookIdRef.current, docIdRef.current));
  }, [readerShell, openingGate]);

  // Where the companion stands, and whether at all. Everywhere but a conversation that
  // has the whole window the bottom-right corner is hers; there the composer is
  // on that edge and she stands above it, off the composer's measured box
  // (companion/corner-placement.ts). Two such conversations here: the full-window
  // chat over the reader, and a talk's coaching or a retell in the library,
  // which says it is up by filling the composer slot.
  const [studyComposer, setStudyComposer] = useState(false);
  const { composerRef: companionComposerRef, placement: companionPlacement } = useCornerLift(
    companionShown,
    call?.view === "chat-main" || studyComposer,
  );
  const studyComposerSlot = useCallback(
    (el: HTMLElement | null) => {
      setStudyComposer(el !== null);
      companionComposerRef(el);
    },
    [companionComposerRef],
  );

  // Stable handlers for the EmbedPDF pane so its React.memo actually holds: any
  // new prop identity here would re-render the whole engine subtree on every
  // shell state change (e.g. AI streaming), which is the popup-jank regression.
  const onEmbedView = useCallback((v: ViewInstance) => {
    viewRef.current = v;
  }, []);
  const onEmbedInitialized = useCallback(() => {
    setStatus("");
    setViewReady(true);
  }, []);
  // The book did not open. Nothing further is coming: the reading area stays
  // empty and onEmbedInitialized never fires, so the status line would go on
  // saying "Rendering…" forever and look exactly like a slow load. Say it
  // instead — the toast names the book while it lasts, the status line keeps
  // saying so beside the title, and the engine's own text goes to the console.
  const onEmbedError = useCallback(
    (e: Error) => {
      const text = openFailureText(docNameRef.current, e);
      console.error(text.detail, e);
      setStatus(text.status);
      pushToast("error", text.toast);
    },
    [pushToast],
  );
  const onEmbedSelect = useCallback((ids: string[]) => setSelectedAnnId(ids[0] ?? null), []);

  // The floating top bar's coming and going; it stays up while a conversation
  // has the window, where there is no page under it to read.
  const lessonCovers = call?.view === "chat-main";
  // The corner card over the page sits below the bar while it is shown and glides up when the bar hides.
  const readerChrome = useReaderChrome(readerPaneRef, readerBarRef, !!title && !lessonCovers, {
    toolType,
    pageIndex: stats?.pageIndex ?? null,
    isOverlayOpen: () =>
      !!popup || call?.view === "bubble" || !!fingerSel || quoteHlActive || overlayLayerOpen(),
    getContentState: () =>
      `${popup ? 1 : 0}:${fingerSel ? 1 : 0}:${selectedAnnId ?? ""}:${call?.view ?? ""}:${quoteHlActive ? 1 : 0}:${stats?.pageIndex ?? ""}`,
  });
  const revealReaderChrome = readerChrome.reveal;
  const readerCornerCard = `absolute right-3 z-50 motion-safe:transition-[top] motion-safe:duration-200 ${readerChrome.shown ? "top-safe-offset-16" : "top-safe-offset-3"}`;

  // Escape closes whatever is topmost (ui/components/reader/escape.ts; the call
  // by the same path as the hang-up button); Ctrl/Cmd+\ toggles the sidebar.
  // Escape works even while a composer has focus; the sidebar toggle is ignored
  // while typing so it doesn't fight text input. The session's own reference to
  // the open call (not `call`) keeps this listener stable across a streaming
  // reply's frequent state churn.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === "Escape") {
        const target = escapeTarget({
          readerSettings,
          settingsShowing,
          quoteHighlight: quoteHlActive,
          call: currentCall(),
          popup: !!popup,
          sidebarOpen,
          sidebarColumn,
        });
        if (target === "reader-settings") setReaderSettings(false);
        else if (target === "settings") setHomeScreen(screenBeforeSettings.current);
        else if (target === "quote-highlight") viewRef.current?.clearQuoteHighlight();
        else if (target === "aside") returnFromAside();
        else if (target === "call") endCall();
        else if (target === "popup") setPopup(null);
        else if (target === "sidebar") setSidebarOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing =
        !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;
      // Tab reaches the reader's floating bar even while it is away.
      if (e.key === "Tab") revealReaderChrome();
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        toggleReaderPanel(() => setSidebarOpen((v) => !v), undefined, { scales: stats?.layout !== "paged" });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [readerSettings, settingsShowing, popup, endCall, currentCall, returnFromAside, quoteHlActive, sidebarOpen, sidebarColumn, revealReaderChrome, stats?.layout]);

  // Which half of prep this document gets. Whichever run exists on disk wins;
  // with neither, the citation density decides (reading/prep/kind.ts). Read off
  // the snapshots rather than the store, so the panel follows a run that has
  // just started without waiting for anything to be written.
  const panelPrepKind = prepKind({
    papers: !!prepSnap?.state,
    chapters: !!spineSnap?.state,
    // Still extracting: "unknown" is the honest answer, and it is what the panel
    // shows until the text is in.
    shape: fulltext ? documentShape(fulltext) : "unknown",
  });

  // Background work the drawer would show if open (papers prep only; chapter
  // prep runs silently behind the Lesson/Audiobook entry gate).
  const sidebarBusy = panelPrepKind === "papers" && !!prepSnap?.running;

  const inReader = !!title;
  const bookPrepBypassed =
    import.meta.env?.VITE_DEMO === "1" || panelPrepKind === "papers" || !bookIdRef.current;
  bookPrepBypassedRef.current = bookPrepBypassed;
  const bookPrepStatus = useBookPrepStatus(
    inReader ? bookIdRef.current : null,
    bookTitle || docNameRef.current || "",
    bookPrepBypassed,
  );
  useEffect(() => {
    if (panelPrepKind !== "papers" && sidebarTab === "prep") {
      setSidebarTab("outline");
    }
  }, [panelPrepKind, sidebarTab]);
  useReadingFocus(inReader && viewReady && !!embedDoc && !readerSettings && !lessonCovers, readerPaneRef, viewRef, stats);
  useRecapJobs(inReader ? bookIdRef.current : null, gates.companion);
  // Off the book the pages sit on a sheet beside the sidebar; its inset is
  // published for what stands over it (base/shell-sheet.ts).
  useShellSheet(!inReader);
  // Lumen pressed over the page opens this book's lesson, not Lumen's own
  // conversation (lesson-entry.ts openLessonDoor).
  useEffect(() => (inReader ? registerLessonDoor(openBookThread) : undefined), [inReader, openBookThread]);

  const openShelfBook = useCallback(async (bookId: string) => {
    for (const topic of topics ?? []) {
      const file = topic.files.find((one) => one.hash === bookId);
      if (file) {
        await openFile(file, topic.id);
        return;
      }
    }
  }, [topics, openFile]);
  openBookRef.current = openShelfBook;

  const recentHomeBook = topics === null ? undefined : mostRecentlyOpened(topics);
  const openHomeRecap = async (target: HomeRecapTarget) => {
    if (recentHomeBook?.file.hash !== target.bookId) return;
    await openFile(recentHomeBook.file, recentHomeBook.topic.id, target.page);
    if (!target.threadId || docIdRef.current !== target.bookId) return;
    const thread = getThread(target.bookId, target.threadId);
    if (thread) reopenThreadCall(thread, { view: "chat-main", anchor: { x: 0, y: 0 } });
  };

  // An intake attaches the document before the shelf has refreshed.
  const openIntakeDocument = useCallback(async (doc: { hash: string; topicId: string }) => {
    const topic = (await listTopics()).find((one) => one.id === doc.topicId);
    const file = topic?.files.find((one) => one.hash === doc.hash);
    if (file) await openFile(file, doc.topicId);
  }, [openFile]);

  const readerVoiceThread = visibleReaderVoiceConversation(
    call,
    { bookId: bookIdRef.current, docId: docIdRef.current },
    !!focusChapter,
  );
  const readerVoiceConversation = call && readerVoiceThread ? {
    ...readerVoiceThread,
    ensure: () => ensureAsideRecord(call),
    send: sendCallMessage,
  } : undefined;
  // Where the soul may take the reader (docs/71, ui/components/base/places.ts).
  // The table is registered here because the moves are this shell's state; it
  // is registered again whenever they change, which replaces the previous set
  // rather than adding a second one.
  useEffect(
    () =>
      registerPlaces(
        shellPlaces({
          goToScreen: setHomeScreen,
          reader: { isOpen: () => inReader, close: closeReader },
        }),
      ),
    [inReader, closeReader],
  );

  // The one way in: the sidebar's bottom row, the reader's top bar, and the
  // notice that says no provider is configured. Which form Settings takes is
  // the shell's business, not the caller's.
  const openSettings = () => {
    if (inReader) {
      setReaderSettings(true);
      return;
    }
    if (homeScreen !== "settings") screenBeforeSettings.current = homeScreen;
    setHomeScreen("settings");
  };
  // A bubble on a conversation that has not started, with nowhere to send it:
  // the Settings guidance takes the bubble's place. `configured` is what decides
  // it — an empty bubble is now the ordinary opening state (it offers the intent
  // chips), so emptiness on its own says nothing about the provider.
  const showGuidance = call?.view === "bubble" && call.messages.length === 0 && !configured;
  // The last AI row, not the last row: a steered line sits below the row still
  // being written, and Stop must stay while that row streams.
  const aiMsgs = call?.messages.filter((m) => m.role === "ai") ?? [];
  const streaming = !!aiMsgs[aiMsgs.length - 1]?.streaming;

  // Ctrl/Cmd + = / - / 0 on the page. No control goes with it: the More menu
  // already carries the three visible zoom items.
  useReaderZoomKeys({
    view: viewRef,
    layout: stats?.layout,
    ctx: { inReader, chatFullWindow: lessonCovers },
  });

  // What an empty conversation offers. A mark and an aside drawn on the page
  // open on the passage; one opened on words out of a reply has no marked
  // passage and nothing offered there may claim it has; the book-level thread
  // offers nothing at all and the reader types (reading/intents.ts).
  const callIntents = call?.aside
    ? asideIntents(call.aside.from)
    : openingIntents(call?.isBook ?? false);

  // The two pens, aimed at the conversation on screen (docs/09). The rack is
  // always live and its target follows the main view: the classroom covers the
  // reader, so while it is up a stroke lands on a reply. Only there — in the
  // corner bubble the page is what the reader is looking at.
  //
  // Whether the AI pen is on offer at all was settled above, in the tool: a rack
  // that cannot open a level is not holding it.
  const chatPen: MarkPen | null =
    toolType === "none" || toolType === "navlock" ? null : toolType;
  const chatMarkHost = useMemo<ChatMarkHost | null>(
    () =>
      call?.view === "chat-main" && call.threadId
        ? {
            threadId: call.threadId,
            pen: chatPen,
            color: chatPen === "ai" ? AI_PEN_COLOR : HIGHLIGHT_COLOR,
            marks: traceAnns,
            onDraw: drawChatMark,
            onOpen: openChatMark,
          }
        : null,
    [call?.view, call?.threadId, chatPen, traceAnns, drawChatMark, openChatMark],
  );

  // The empty state, and whether there is a lesson to go back to.
  //
  // A side conversation drawn on the page is a marked passage like any other and
  // keeps the passage wording (docs/09); only one pulled out of a reply has no
  // passage to name. And a conversation whose parent is gone — a delete that
  // arrived from another device — still says what it is about, without offering
  // a way back that could only apologise. The way on from there is the
  // blackboard, which the gate lights for exactly this case.
  const spanAside = call?.aside?.from === "chat";
  const asideBack =
    call?.aside && parentThreadThere(call.aside.parentThreadId) ? returnFromAside : undefined;

  // And why it is short, while it is. Extracting the text is what the chapter
  // chip waits on, and on a long book that is tens of seconds of the entry
  // looking like it has nothing to offer.
  const callNote = call?.isBook
    ? bookTextNotice(bookTextState(fulltext, fulltextPending))
    : null;

  // Host for inline [fig:N] cards (M9): resolve/raster/jump against the open
  // book. Null when the book has no figures, so cards fall back to text chips.
  const figureHost = useMemo<FigureHost | null>(() => {
    if (figures.length === 0) return null;
    return {
      getFigure: (id) => findFigureById(figures, id),
      renderCard: async (figure) => {
        const buf = bufferRef.current;
        const docId = docIdRef.current;
        if (!buf || !docId) return null;
        const r = await renderFigure(docId, buf, figure, "card");
        return r ? { src: r.dataUrl, width: r.width, height: r.height } : null;
      },
      onJump: (figure) => onCitation({ kind: "figure", id: figure.id }),
    };
  }, [figures, onCitation]);

  // The names a [name p.N] citation may carry (reading/session/citations.ts):
  // the prepped slugs, null until prep state has loaded, and the supplements'
  // titles (docs/67). Keyed on the names themselves so the sources keep their
  // identity across the status changes that fire while prep runs, which is what
  // keeps every rendered reply from re-linkifying each time.
  const prepSlugKey = prepSnap?.state?.papers.map((p) => p.slug).join("\n") ?? null;
  const supplementKey = supplements.map((one) => one.title).join("\n");
  const citationSourcesValue = useMemo(
    () => citationSources(prepSlugKey, supplementKey),
    [prepSlugKey, supplementKey],
  );

  // Whether a citation's quote is really on the page it names — what decides
  // whether a reply prints it as the book's words or falls back to a bare page
  // chip (QuoteCheckContext). One check per book text, so its cache empties
  // whenever the text changes.
  const verifyQuote = useMemo<QuoteCheck>(() => createQuoteCheck(fulltext), [fulltext]);

  const readerSettingsDialog = (lumen?: ReactNode, lumenShown?: boolean, lumenChatOpen?: boolean) => (
    <SettingsDialog
      settings={settings}
      onSettingsChange={applySettings}
      device={device}
      onDeviceChange={applyDevice}
      onClose={() => setReaderSettings(false)}
      lumen={lumen}
      lumenShown={lumenShown}
      lumenChatOpen={lumenChatOpen}
    />
  );

  return (
    <CardRegistryProvider>
    <CitationContext.Provider value={onCitation}>
    <PrepSlugContext.Provider value={citationSourcesValue}>
    <FigureContext.Provider value={figureHost}>
    <QuoteCheckContext.Provider value={verifyQuote}>
    {/* p-safe: the insets off the book (iPad, viewport-fit=cover). Inside the
        reader the page runs full-bleed behind the status bar and home
        indicator, and the floating bar, sidebar and lesson cover clear the
        safe area themselves (docs/pitfall/74).
        KeyboardShell: the iPad's first keyboard scrolls the whole document up
        by its height (docs/pitfall/443); the shell moves back into view without
        changing size, so neither reader beside the chat is laid out again. */}
    <KeyboardShell
      className={`relative flex flex-col h-full${
        inReader ? (call?.view === "chat-main" ? " bg-chat-surface" : "") : " p-safe bg-shell-ground"
      }`}
    >
      <main className="relative flex-1 min-h-0 flex">
        {!inReader && (
          <AppSidebar
            active={activeNavFor(homeScreen)}
            onSelect={(id) => {
              // Lumen's conversation stands in the column beside the sidebar;
              // a row is a way out of it, as its close was.
              leaveDoor();
              // Topics from inside a topic goes back to the shelf: the item is
              // already lit, so the only thing left for it to mean is "up".
              if (id === "topics" && homeScreen === "library") setActiveTopicId(null);
              setHomeScreen(screenForNav(id));
            }}
            onOpenSettings={() => {
              leaveDoor();
              openSettings();
            }}
            settingsAlert={syncReport.alert !== "none"}
            collapsed={shellSidebarCollapsed}
          />
        )}
        {/* Sidebar sits on the LEFT (Zotero iPad Annotations position); the
            right side is reserved for the future AI column. */}
        {inReader && (
          <Sidebar
            open={sidebarOpen}
            tab={sidebarTab}
            showPrepTab={panelPrepKind === "papers"}
            stats={embedDoc ? stats : null}
            onClose={() => setSidebarOpen(false)}
            onSelectTab={(t) => {
              if (t === "prep" && activeTopic) logEvent(activeTopic.id, "prep-tab-open");
              setSidebarTab(t);
            }}
            fulltext={bookFulltext}
            fulltextPending={bookFulltextPending}
            bookTitle={bookTitle}
            supplements={supplements}
            docId={docId}
            bookId={bookIdRef.current}
            displaySource={(url) => displaySource(url) ?? ""}
            onOpenBook={() => {
              if (closesOnNavigate(sidebarColumn)) setSidebarOpen(false);
              void backToBook();
            }}
            onOpenSupplement={(hash) => {
              if (closesOnNavigate(sidebarColumn)) setSidebarOpen(false);
              openSupplement(hash);
            }}
            onNavigatePage={(page) => {
              // The drawer closes on the way out: its backdrop covers the reader
              // and only answers a tap, so a jump that left it open would land on
              // a page the finger cannot scroll. The column stays, so the reader
              // keeps their place in the list they are working down.
              if (closesOnNavigate(sidebarColumn)) setSidebarOpen(false);
              // The chapters are the book's, so a chapter picked while a
              // supplement is on screen is also the way back to the book.
              if (docIdRef.current !== bookIdRef.current) {
                void backToBook()?.then(() => viewRef.current?.navigate({ pageIndex: page - 1 }));
                return;
              }
              viewRef.current?.navigate({ pageIndex: page - 1 });
            }}
            annotations={traceAnns as unknown as PopupAnnotation[]}
            selectedId={selectedAnnId}
            hasThread={hasThread}
            onSelectAnnotation={onTraceSelect}
            onDeleteAnnotation={deleteTraceAnnotation}
            onOpenThread={openThreadForAnnotation}
            prepPanel={
              <PrepPanel kind={panelPrepKind} papers={prepPanelProps} chapters={spinePanelProps} />
            }
          />
        )}

        {/* The reading column: the page, and the top bar floating over it.
            Hidden rather than unmounted outside the reader: the pane's ref is
            handed to the gesture hooks, and a flex sibling with no content
            would still take half the row away from the home screens beside
            the sidebar. */}
        <div className={inReader ? "relative flex-1 min-w-0 h-full" : "hidden"}>
        {/* The top bar floats over the page as three capsules and goes away
            while the reader reads (use-reader-chrome.ts): down a scroll or
            after the pointer rests, back on a scroll up, a movement or Tab.
            Away, it is inert. Navigation on the left, the tool group in the
            middle, the AI entry and More on the right. */}
        {inReader && (
          <header
            ref={readerBarRef}
            data-reader-chrome="top"
            aria-hidden={!readerChrome.shown || undefined}
            className={readerChromeClass(readerChrome.shown, lessonCovers ? "z-50" : undefined)}
            onPointerEnter={readerChrome.onPointerEnter}
            onPointerLeave={readerChrome.onPointerLeave}
            {...inertWhen(!readerChrome.shown)}
          >
              <ReaderTopBar
                view={viewRef}
                stats={stats}
                viewReady={viewReady}
                sidebarOpen={sidebarOpen}
                sidebarBusy={sidebarBusy}
                onToggleSidebar={() => setSidebarOpen((v) => !v)}
                onCloseReader={closeReader}
                status={status}
                tool={{ type: toolType, color: HIGHLIGHT_COLOR }}
                onToolChange={(t) => setPickedTool(t.type)}
                gate={gate}
                companionShown={companionShown}
                callControlsRef={setReaderCallTarget}
                conversation={
                  call?.view === "chat-main"
                    ? call.aside && asideBack
                      ? { back: { label: t("phone.lesson.backToLesson"), onClick: asideBack } }
                      : { onClose: endCall }
                    : null
                }
                {...(audiobookEnabled ? { onOpenAudiobook: openGatedAudiobook } : {})}
                onOpenBookThread={openBookThread}
                prepStatus={bookPrepStatus}
                onOpenSettings={openSettings}
                settingsAlert={syncReport.alert !== "none"}
                update={<UpdateEntry update={appUpdateState} onUpdate={startAppUpdate} className={BAR_PILL} />}
              />
          </header>
        )}
        {/* The reading frame: where a cover flies to and the page flies back
            into its cover from (book-flight/flight.ts), and what holds a new
            book's pane until its first screen is painted (first-screen.ts). */}
        <div
          ref={readerPaneRef}
          className="relative h-full w-full bg-page"
          data-book-frame=""
          onPointerDownCapture={dismissOnPaneTouch}
          onPointerUpCapture={onPanePointerUp}
        >
          {embedDoc && (
            <BookPane
              book={embedDoc}
              onView={onEmbedView}
              onInitialized={onEmbedInitialized}
              onError={onEmbedError}
              onChangeViewState={persist}
              onChangeViewStats={setStats}
              onSaveAnnotations={onSaveAnnotations}
              onDeleteAnnotations={onDeleteAnnotations}
              onSelectAnnotations={onEmbedSelect}
              onSetAnnotationPopup={onSetAnnotationPopup}
              onQuoteHighlightChange={setQuoteHlActive}
              onSelection={onFingerSelection}
            />
          )}
          {embedDoc && fingerSel && (
            <PhoneSelection
              selection={fingerSel.selection}
              frame={fingerSel.frame}
              onMoveEnd={(end, x, y) => viewRef.current?.moveSelectionEnd(end, x, y)}
              onHighlight={highlightSelection}
              onAsk={() => {
                // Inside a side conversation no new one opens: the AI pen's rule
                // (reading/turn/call-state.ts), said the way the rack says it.
                if (gate.aiPen !== null) {
                  pushToast("warn", gate.aiPen);
                  return;
                }
                const last = fingerSel.selection.rects[fingerSel.selection.rects.length - 1];
                askAboutSelection({ x: last.left + last.width / 2, y: last.top + last.height });
              }}
            />
          )}
        </div>
        </div>

        {/* The column beside the sidebar, drawn as the sheet on the ground
            (base/shell-sheet.ts). The home screens position themselves over
            it, so it is what they are inset to rather than the whole row. */}
        {/* Off the book Lumen stands free at the top centre; the screens start
            under him (companion/LumenTop.tsx sets the property). */}
        <div className={inReader ? "contents" : SHEET_CLASS} data-shell-sheet={inReader ? undefined : ""}>
        {!inReader && !doorOpen && <ShellSidebarToggle collapsed={shellSidebarCollapsed} onToggle={toggleShellSidebar} />}
        {/* Across from the toggle, left of Lumen's call key when he is out. */}
        {!inReader && !doorOpen && (
          <UpdateEntry
            update={appUpdateState}
            onUpdate={startAppUpdate}
            className={`${SHEET_UPDATE_CLASS} ${gates.companion ? SHEET_UPDATE_BESIDE_CALL : SHEET_UPDATE_ALONE}`}
          />
        )}
        <div
          className={inReader ? "contents" : "absolute inset-x-0 bottom-0"}
          style={inReader ? undefined : { top: "max(var(--lumen-free-room, 0px), var(--shell-sheet-tools-room, 0px))" }}
        >
          {!inReader && homeScreen === "vestibule" && (
            <div className="absolute inset-0 overflow-y-auto bg-page">
              <Vestibule
                continueBook={recentHomeBook
                  ? { file: recentHomeBook.file, topicName: recentHomeBook.topic.name }
                  : recentHomeBook}
                onContinue={continueReading}
                topics={topics}
                onOpenLibrary={() => setHomeScreen("library")}
                onOpenTopic={(t) => {
                  setActiveTopicId(t.id);
                  setHomeScreen("library");
                }}
                onCreateTopic={(name) => {
                  void createTopic(name).then(() => refreshTopics());
                }}
                lumenRef={homeLumen.lumenRef}
                bubbleRef={homeLumen.bubbleRef}
              />
            </div>
          )}

          {!inReader && settingsShowing && (
            <SettingsView
              settings={settings}
              onSettingsChange={applySettings}
              device={device}
              onDeviceChange={applyDevice}
            />
          )}


          {!inReader && homeScreen === "library" && (
            <ComposerSlotContext.Provider value={studyComposerSlot}>
              <LibraryScreen
                topics={topics ?? []}
                activeTopic={activeTopic}
                onOpenTopic={(t) => setActiveTopicId(t.id)}
                onAddFile={addFile}
                onOpenFile={openFile}
                onTopicsChanged={refreshTopics}
                onSay={(line) => pushToast("error", line)}
                onTell={(line) => pushToast("info", line)}
              />
            </ComposerSlotContext.Provider>
          )}
        </div>
        </div>

        {popup && (
          <AnnotationPopup
            annotation={popup.annotation as unknown as PopupAnnotation}
            anchor={popup.anchor}
            onChange={(id, patch) => patchAnnotation(id, patch)}
            onDelete={(id) => removeAnnotation(id)}
            onClose={() => {
              setPopup(null);
              setSelectedAnnId(null);
            }}
          />
        )}

        {call?.view === "bubble" && !showGuidance && (
          <CallBubble
            anchor={call.anchor}
            messages={chatBox.messages}
            voiceThread={readerVoiceThread}
            focusComposerRef={chatBox.focusComposerRef}
            revealLatest={chatBox.revealLatest}
            onSend={sendCallMessage}
            allowDictationAudio
            onExpand={showChatMain}
            onClose={endCall}
            pendingImages={pendingImages}
            onRemoveImage={removePendingImage}
            hint={imageHint}
            streaming={streaming}
            onStop={stopTurn}
            onCardAction={onCardAction}
            voice={callVoice}
            intents={callIntents}
            onBackToLesson={asideBack}
          />
        )}

        {/* No provider configured: guide to Settings instead of chatting. The
            bubble is empty either way now, so this is keyed on `configured`
            alone — see showGuidance. */}
        {showGuidance && call && (
          <div
            className={`fixed anchor-safe ${OVERLAY_Z.floating} flex w-[300px] flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-[0_8px_40px_rgba(0,0,0,0.18)]`}
            // anchor-safe clamps this inside the safe area (docs/pitfall/74) and
            // re-solves on resize and rotation, which the viewport width read
            // once at render did not. --anchor-h is an estimate: the card holds
            // one line and a button row.
            style={
              {
                "--anchor-x": `${call.anchor.x - 150}px`,
                "--anchor-y": `${call.anchor.y + 10}px`,
                "--anchor-w": "300px",
                "--anchor-h": "160px",
              } as CSSProperties
            }
          >
            <p className="m-0 text-sm text-muted-foreground">{t("shell.call.configurePrompt")}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={endCall}>
                {t("shell.action.dismiss")}
              </Button>
              <Button onClick={openSettings}>
                {t("shell.call.openSettings")}
              </Button>
            </div>
          </div>
        )}

        {/* A failed turn stays visible; offer a retry (docs/03: errors not swallowed). */}
        {call?.error && (
          <button
            className={`fixed bottom-safe-6 left-1/2 ${OVERLAY_Z.floatingTop} -translate-x-1/2 rounded-full border border-border bg-card px-4 py-1.5 text-sm shadow-md hover:bg-muted`}
            onClick={retryCall}
          >
            {t("shell.call.retry")}
          </button>
        )}

        {/* chat-main: chat takes the whole window over the still-mounted reader
            (z-cover, reading state kept), reading shrinks to the corner card. */}
        {call?.view === "chat-main" && (
          <div className={`${LESSON_COVER_CLASS} z-40`}>
            <CallView
              messages={chatBox.messages}
              voiceThread={readerVoiceThread}
              focusComposerRef={chatBox.focusComposerRef}
              revealLatest={chatBox.revealLatest}
              cornerCard={(() => {
                // Only page marks with an excerpt get the reading preview card.
                const anchoring = annsRef.current.get(call.annotationId);
                const excerpt = (isPageMark(anchoring) ? markExcerpt(anchoring) : "") || null;
                if (!excerpt) return undefined;
                const context = [title, stats?.pageLabel ? t("chat.call.pageBadge", { page: stats.pageLabel }) : ""].filter(Boolean).join(" · ");
                return (
                  <ReadingPipCard
                    excerpt={excerpt}
                    title={context}
                    onClick={() => {
                      onPositionClick();
                      swapToReading();
                    }}
                  />
                );
              })()}
              onSend={sendCallMessage}
              allowDictationAudio
              onHangUp={endCall}
              pendingImages={pendingImages}
              onRemoveImage={removePendingImage}
              composerRef={companionComposerRef}
              hint={imageHint}
              streaming={streaming}
              onStop={stopTurn}
              onCardAction={onCardAction}
              chapterFocus={
                // A side conversation has no chapter of its own — it reads the
                // one its parent is parked on.
                call.aside
                  ? null
                  : {
                      // The chapter as the book names it: `number` is parsed
                      // out of the title, so the title already carries it.
                      // Absent when the conversation has not settled on one,
                      // which the line handles — preparation can be running
                      // with no chapter in focus.
                      ...(focusChapter
                        ? {
                            chapter: focusChapter.title,
                            firstPage: focusChapter.startPage,
                            lastPage: focusChapter.endPage,
                            onClear: () => setFocusChapter(null),
                          }
                        : {}),
                      preparing: sidebarBusy,
                    }
              }
              aside={call.aside ? { onBack: asideBack } : undefined}
              marks={chatMarkHost}
              emptyTitle={
                spanAside
                  ? t("shell.call.askAboutThisTitle")
                  : call.isBook
                    ? title ?? t("shell.call.thisBookFallback")
                    : undefined
              }
              // With no chips left (docs/09), the placeholder is the only
              // thing saying what this room is for: being taught out of the
              // book, not asked about a book you have read.
              placeholder={
                spanAside
                  ? t("shell.call.askAboutThisPlaceholder")
                  : call.isBook
                    ? t("shell.call.teachPlaceholder")
                    : undefined
              }
              intents={callIntents}
              emptyNote={callNote}
              voice={callVoice}
              footer={
                isBookLesson(call) && !call.aside && audiobookEnabled ? (
                  <div className="mb-2 flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="chip-capsule"
                      data-audiobook-trigger="lesson-chip"
                      onClick={openGatedAudiobook}
                    >
                      <IconHeadphones size={15} />
                      <span>
                        {audiobook.hasLecture
                          ? t("reader.audiobook.resumeChip", { act: audiobook.actIndex + 1, total: audiobook.totalActs })
                          : t("reader.audiobook.lessonChip")}
                      </span>
                    </Button>
                  </div>
                ) : undefined
              }
              stickKey={call.threadId}
              hostBar
            />
          </div>
        )}

        {/* The lesson stays open behind Lumen while its PDF quote is highlighted. */}
        {call?.view === "chat-pip" && !(embedDoc?.format === "pdf" && quoteHlActive && isBookLesson(call)) && (
          <div className={readerCornerCard}>
            <ChatPipCard
              lastMessage={chatGlance(call.messages)}
              onClick={showChatMain}
              onHangUp={endCall}
            />
          </div>
        )}

        {audiobook.stageProps.open && <AudiobookStage {...audiobook.stageProps} />}
      </main>

      <Toast toasts={toasts} onDismiss={dismissToast} />
      {/* Sign-in and lock screens (docs/platform/713); nothing while licensing is off. */}
      <LicenseGate />

      {/* The running translation's count, and the hand-off onto the document it
          produced: the original is off the shelf by then (reading/translate). */}
      <TranslateStatus
        openDocId={() => docIdRef.current}
        onReopen={reopenReplacement}
      />
      <VoiceModelGate />
      <BookPrepGate onReadyToast={(msg) => pushToast("info", msg)} />
      {import.meta.env?.DEV && import.meta.env?.MODE !== "test" && import.meta.env?.VITE_DEMO !== "1" && (
        <DevRadioLab />
      )}

      {/* The shell keeps Lumen and the voice session mounted across screens. */}
      {gates.companion && (
      <LumenTop
        shell="desktop"
        shown={companionPlacement.shown}
        inReader={inReader}
        readerChatPage={readerVoiceThread && !readerSettings && !showGuidance ? (isBookLesson(call) ? "lesson" : "thread") : undefined}
        readerVoiceConversation={readerSettings || showGuidance ? undefined : readerVoiceConversation}
        readerControlsVisible={readerChrome.shown}
        readerCallTarget={readerCallTarget}
        onReaderChatTap={chatBox.tap}
        openBookId={readerSettings ? null : bookIdRef.current}
        callBook={inReader ? { id: bookIdRef.current, title } : null}
        onOpenDocument={openIntakeDocument}
        onDoorOpenChange={setDoorOpen}
        renderInSettings={readerSettings ? readerSettingsDialog : undefined}
        homeSlots={!inReader && homeScreen === "vestibule" ? homeLumen.slots : null}
        homeBookId={recentHomeBook?.file.hash ?? null}
        onOpenRecap={(target) => void openHomeRecap(target)}
      />
      )}

      {readerSettings && !gates.companion && readerSettingsDialog()}
    </KeyboardShell>
    </QuoteCheckContext.Provider>
    </FigureContext.Provider>
    </PrepSlugContext.Provider>
    </CitationContext.Provider>
    </CardRegistryProvider>
  );
}

