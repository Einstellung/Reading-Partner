// The phone's shelf (docs/70): the topics, and one level in, what is filed under
// one of them. The same cards the desk draws — the cover band, the label strip,
// the grid's own class names — with everything the phone does not have taken
// off: no renaming, no retell, no rehearsal, no observations. Adding is one
// button on each screen: a topic on the list, an EPUB as the last tile of a topic
// (reading/session/import-book.ts). Deleting is a hold on a card or a row
// (hold-menu.ts), and what goes leaves where it stands.
//
// What it adds instead is the answers only this shell needs: a PDF opens as a
// lesson rather than as pages, a book that is not on this device says so and is
// fetched when it is tapped, and a file the desk has not imported yet says that
// instead of pretending to be either (shelf-list.ts).

import { forwardRef, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useT, type Translate } from "../../../i18n";
import { libraryHas, type LibraryEntry } from "../../../platform/app/library";
import { licenseGate } from "../../../platform/license";
import { getBookThread, loadThreads } from "../../../platform/app/threads";
import { fetchBook, subscribeSyncStatus } from "../../../platform/sync";
import { createTopic, sortedFiles, type Topic } from "../../../platform/app/topics";
import { getFulltext } from "../../../fulltext/store";
import { loadChapterTable } from "../../../reading/lecture/live";
import { importEpub, uploadImported } from "../../../reading/session/import-book";
import { bookPrep } from "../../../reading/session/book-prep";
import ConfirmDestructiveDialog from "../common/ConfirmDestructiveDialog";
import PhoneBackButton from "../common/PhoneBackButton";
import TopicDeleteDialog from "../library/TopicDeleteDialog";
import AddCard from "../shelf/AddCard";
import CoverBand from "../shelf/CoverBand";
import TopicCardButton from "../shelf/TopicCardButton";
import {
  BOOK_READ,
  BOOK_READ_ROW,
  BOOK_TITLE,
  CARD_LABEL,
  CARD_META,
  CARD_TITLE,
  GRID_ITEM,
  HOLD_CARD,
  LIBRARY_GRID,
  ROW,
  ROW_LIST,
  ROW_NAME,
  TOPIC_CARD_FACE,
  SHELF_CARD,
} from "../shelf/cardStyles";
import { staggerStyle } from "../base/motion";
import {
  coverTiles,
  fileCountLabel,
  NEW_TOPIC_BLURB,
  shelfOrder,
  singleCoverTile,
} from "../shelf/topic-shelf";
import { IconBooks, IconCloudDownload } from "../base/icons";
import PageScaffold from "../base/PageScaffold";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { ListRow, ListRowGroup } from "../ui/list-row";
import { OVERLAY_Z } from "../ui/overlay";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import MoveToTopicDialog from "../shelf/MoveToTopicDialog";
import HoldMenu, { HOLDABLE, HOLDABLE_ROW } from "./HoldMenu";
import { visibleItems, type HoldSubject } from "./hold-menu";
import { PHONE_KEY_EDGE_PX, PHONE_KEY_TOP_PX, PHONE_ROW_PX, useLumenRow, usePhoneLumen } from "../companion/phone-row";
import NewTopicSheet from "./NewTopicSheet";
import { useHoldDelete, type HoldDeleteControl, type NoticeKind } from "./use-hold-delete";
import {
  downloadFailureLine,
  downloadPercent,
  lessonNote,
  materialNote,
  materialTap,
  shelfMaterials,
  type DownloadProgress,
  type FetchAbility,
  type ShelfMaterial,
} from "./shelf-list";

export interface PhoneBookOpen {
  bookId: string;
  name: string;
  topicId: string;
  path: string;
  /** An EPUB's conversation to open over the page once the book is up. */
  threadId?: string;
  page?: number;
}

export default function PhoneShelf(props: {
  topics: Topic[] | null;
  // The topic being looked into, or null for the list of topics.
  topic: Topic | null;
  // The library registry, held by the shell so a pull that lands library.json
  // redraws these cards (PhoneApp registers the shelf's pull route). A file
  // that is in a topic but not in here has not been imported on the desk yet,
  // and the card says so rather than guessing (shelf-list.ts).
  entries: Record<string, LibraryEntry>;
  onOpenTopic: (topicId: string) => void;
  onOpenBook: (book: PhoneBookOpen) => void;
  // Into the lesson: a PDF, which this shell teaches rather than draws
  // (docs/70). Same payload as a book — the screen needs the same four things.
  onOpenLesson: (book: PhoneBookOpen) => void;
  onBack: () => void;
  // One line, said out loud: a PDF, or a book this device cannot go and get.
  onSay: (line: string) => void;
  // A book was filed under the topic on this device: the topics are stale.
  onImported: () => Promise<void>;
  // Something was deleted or made here (or failed to be): reread the shelf.
  onChanged: () => Promise<void>;
  // The line after a delete or a new topic, or the one saying it failed.
  onNotice: (kind: NoticeKind, line: string) => void;
}) {
  // Track the previous topic so returning from a topic back to the list plays a
  // subtle pop motion while opening a topic or entering the library pushes in.
  const prevTopicIdRef = useRef<string | null>(props.topic?.id ?? null);
  const transitionClass = props.topic
    ? "animate-phone-push"
    : prevTopicIdRef.current !== null
      ? "animate-phone-pop"
      : "animate-phone-push";
  useEffect(() => {
    prevTopicIdRef.current = props.topic?.id ?? null;
  }, [props.topic?.id]);

  if (props.topic) {
    return (
      <TopicShelf
        key={props.topic.id}
        transitionClass={transitionClass}
        topic={props.topic}
        topics={props.topics ?? []}
        onChanged={props.onChanged}
        onNotice={props.onNotice}
        entries={props.entries}
        onOpenBook={props.onOpenBook}
        onOpenLesson={props.onOpenLesson}
        onBack={props.onBack}
        onSay={props.onSay}
        onImported={props.onImported}
      />
    );
  }
  return (
    <TopicList
      key="topic-list"
      transitionClass={transitionClass}
      topics={props.topics}
      entries={props.entries}
      onOpen={props.onOpenTopic}
      onBack={props.onBack}
      onChanged={props.onChanged}
      onNotice={props.onNotice}
    />
  );
}

// The page every top-level screen wears (base/PageScaffold.tsx, docs/ui/1023):
// the back key's row, the title and its line stand still, the grid scrolls.
// Where Lumen's row is the shelf's own (companion/phone-row.ts), the back key
// shares it; nothing stands beside the title: adding is the grid's last tile.
const ShelfPage = forwardRef<
  HTMLDivElement,
  {
    title: string;
    sub: ReactNode;
    onBack: () => void;
    backLabel: string;
    className: string;
    children: ReactNode;
  }
>(function ShelfPage(props, scrollRef) {
  const lumenRow = useLumenRow();
  const { card } = usePhoneLumen();
  const back = <PhoneBackButton label={props.backLabel} onClick={props.onBack} />;
  const bar = lumenRow ? (
    <div
      className="flex flex-none items-start"
      style={{ height: PHONE_ROW_PX, paddingInline: PHONE_KEY_EDGE_PX, paddingTop: PHONE_KEY_TOP_PX }}
    >
      {/* On Lumen's call card the key stands over it. */}
      <div className={cn(card && cn("relative", OVERLAY_Z.floatingTop))}>{back}</div>
    </div>
  ) : (
    <div className="flex min-h-11 flex-none items-center px-4 pt-3">{back}</div>
  );
  return (
    <PageScaffold ref={scrollRef} bar={bar} title={props.title} sub={props.sub} className={props.className}>
      {props.children}
    </PageScaffold>
  );
});

// What both lists hand the hold: the menu next to the held one, and the
// confirmation or the topic sheet for what was picked in it.
function HoldLayer(props: { hold: HoldDeleteControl; topics?: Topic[] }) {
  const { hold } = props;
  return (
    <>
      <HoldMenu {...hold.menu} />
      {hold.ask && (
        <ConfirmDestructiveDialog
          title={hold.ask.words.title}
          description={hold.ask.words.description}
          actionLabel={hold.ask.words.action}
          open
          onOpenChange={(open) => !open && hold.endAsk()}
          onConfirm={hold.confirm}
        />
      )}
      {hold.moveAsk && (
        <MoveToTopicDialog
          open
          sheet
          fileName={hold.moveAsk.fileName}
          targets={hold.moveAsk.targets}
          onOpenChange={(open) => !open && hold.endAsk()}
          onPick={(to) => {
            hold.confirmMove(to);
            hold.endAsk();
          }}
        />
      )}
      {hold.topicAsk && props.topics && (
        <TopicDeleteDialog
          topic={hold.topicAsk}
          topics={props.topics}
          onOpenChange={(open) => !open && hold.endAsk()}
          onConfirm={hold.confirmTopic}
        />
      )}
    </>
  );
}

function TopicList(props: {
  transitionClass: string;
  topics: Topic[] | null;
  entries: Record<string, LibraryEntry>;
  onOpen: (topicId: string) => void;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onNotice: (kind: NoticeKind, line: string) => void;
}) {
  const t = useT();
  // Newest first, as on the desk: a topic made here lands at the top.
  const all = shelfOrder(props.topics ?? []);
  const surface = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const nameField = useRef<HTMLInputElement | null>(null);
  const [naming, setNaming] = useState(false);

  const hold = useHoldDelete({
    host: surface,
    subjectOf: (key) => {
      const topic = all.find((t) => t.id === key);
      return topic ? { kind: "topic", topic } : null;
    },
    presentKeys: all.map((t) => t.id),
    topics: all,
    entries: props.entries,
    onNotice: props.onNotice,
    onChanged: props.onChanged,
  });
  const topics = visibleItems(all, hold.hidden, (t) => t.id);

  // Opened and focused inside the tap: iOS raises the keyboard only for a
  // focus made during the gesture (NewTopicSheet.tsx).
  const startNaming = () => {
    flushSync(() => setNaming(true));
    nameField.current?.focus({ preventScroll: true });
  };

  const create = (name: string) => {
    setNaming(false);
    void createTopic(name)
      .then(async () => {
        // The new card is the first one; the list goes back up to where it lands.
        scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
        await props.onChanged();
        props.onNotice("info", t("phone.shelf.created", { name }));
      })
      .catch((e: unknown) => {
        console.error("failed to create the topic", e);
        props.onNotice("error", t("phone.shelf.createFailed"));
      });
  };

  return (
    // The hold listens on this wrapper; it draws no box of its own.
    <div ref={surface} className="contents">
      <ShelfPage
        ref={scroller}
        title={t("phone.shelf.libraryLabel")}
        sub={props.topics === null ? <Skeleton className="mt-0.5 h-3.5 w-20" /> : topicLine(t, topics)}
        backLabel={t("phone.shelf.backHome")}
        onBack={props.onBack}
        className={cn(SHELF_SURFACE, props.transitionClass)}
      >
        {props.topics === null ? (
          <div className={`${LIBRARY_GRID} grid-cols-2`} aria-hidden="true" data-placeholder="phone-topics">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn(SHELF_CARD, "cursor-default")}>
                <Skeleton className="aspect-[3/4] w-full rounded-none" />
                <div className={cn(CARD_LABEL, "pr-2.5")}>
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="mt-2 h-3 w-2/5" />
                </div>
              </div>
            ))}
          </div>
        ) : topics.length === 0 ? (
          <EmptyState
            className="mt-6 rounded-2xl border border-border-soft bg-card shadow-raised"
            icon={<IconBooks size={26} />}
            title={<>{t("phone.shelf.noTopicsYet")} </>}
            description={NEW_TOPIC_BLURB}
            action={
              <Button size="lg" className="rounded-xl px-5" onClick={startNaming}>
                {t("phone.shelf.newTopic")}
              </Button>
            }
          />
        ) : (
          <ul className={`${LIBRARY_GRID} grid-cols-2`}>
            {topics.map((topic, i) => (
              <li key={topic.id} className={GRID_ITEM} style={staggerStyle(i)}>
                <TopicCardButton
                  data-hold={topic.id}
                  className="data-held:relative data-held:z-21"
                  onClick={() => props.onOpen(topic.id)}
                >
                  <span className={TOPIC_CARD_FACE}>
                    <CoverBand tiles={coverTiles(topic)} />
                    <span className={cn(CARD_LABEL, "pr-2.5")}>
                      <span className={CARD_TITLE}>{topic.name}</span>
                      <span className={CARD_META}>{fileCountLabel(topic.files.length)}</span>
                    </span>
                  </span>
                </TopicCardButton>
              </li>
            ))}
            {/* Making a topic is the grid's last tile, not a key in the header:
                the top of the phone belongs to Lumen's row. */}
            <AddCard topic label={t("phone.shelf.newTopic")} onClick={startNaming} />
          </ul>
        )}
      </ShelfPage>
      <HoldLayer hold={hold} topics={all} />
      <NewTopicSheet
        open={naming}
        onOpenChange={setNaming}
        onCreate={create}
        inputRef={nameField}
      />
    </div>
  );
}

// The shelf's surface: no text selection or callout under a hold.
const SHELF_SURFACE = "bg-background select-none [-webkit-touch-callout:none]";

function topicLine(t: Translate, topics: Topic[]): string {
  return t("phone.shelf.topicCount", { count: topics.length });
}

function TopicShelf(props: {
  transitionClass: string;
  topic: Topic;
  topics: Topic[];
  onChanged: () => Promise<void>;
  onNotice: (kind: NoticeKind, line: string) => void;
  entries: Record<string, LibraryEntry>;
  onOpenBook: (book: PhoneBookOpen) => void;
  onOpenLesson: (book: PhoneBookOpen) => void;
  onBack: () => void;
  onSay: (line: string) => void;
  onImported: () => Promise<void>;
}) {
  const t = useT();
  const { topic, entries } = props;
  // The book ids whose bytes are in the library directory. Null while it is
  // being worked out: "in the cloud" is a claim about a directory nobody has
  // listed yet.
  const [onDevice, setOnDevice] = useState<ReadonlySet<string> | null>(null);
  const [can, setCan] = useState<FetchAbility>({ configured: false, signedIn: false });
  const [downloading, setDownloading] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [importing, setImporting] = useState(false);
  // Bumped when a download puts a book's bytes here: the cover of a book that
  // was in the cloud could not be rendered before, and nothing about the files
  // themselves changed to say it can be now.
  const [coverRevision, setCoverRevision] = useState(0);

  const files = sortedFiles(topic);

  // Which of this topic's books have their bytes here. Re-run whenever the
  // shell hands down a new topic or a new registry — a pull that wrote
  // topics.json or library.json does both (PhoneApp), and a book downloaded
  // here does it on its own.
  const readOnDevice = useCallback(async (): Promise<void> => {
    const here = new Set<string>();
    await Promise.all(
      sortedFiles(topic).map(async (f) => {
        if (f.hash && (await libraryHas(f.hash).catch(() => false))) here.add(f.hash);
      }),
    );
    setOnDevice(here);
  }, [topic, entries]);

  useEffect(() => {
    void readOnDevice();
  }, [readOnDevice]);

  useEffect(
    () => subscribeSyncStatus((s) => setCan({ configured: s.configured, signedIn: s.signedIn })),
    [],
  );

  const listed = shelfMaterials(files, entries, onDevice ?? new Set());

  const surface = useRef<HTMLDivElement | null>(null);
  const hold = useHoldDelete({
    host: surface,
    subjectOf: (key) => {
      const m = listed.find((x) => x.file.path === key);
      return m ? materialSubject(topic, m) : null;
    },
    presentKeys: listed.map((m) => m.file.path),
    topics: props.topics,
    entries,
    onNotice: props.onNotice,
    onChanged: props.onChanged,
  });
  const materials = visibleItems(listed, hold.hidden, (m) => m.file.path);
  const books = materials.filter((m) => !m.article);
  const articles = materials.filter((m) => m.article);
  const pdfIds = books
    .filter((m) => m.format === "pdf" && m.bookId)
    .map((m) => m.bookId as string)
    .join(" ");

  // How far each lesson has got, one card at a time. Two local reads per PDF:
  // the book's conversations, and the chapter table, which is derived from the
  // full text and so exists only for a paper a lesson has already read here
  // (shelf-list.ts lessonNote says what is left when it does not).
  const [lessonNotes, setLessonNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = pdfIds ? pdfIds.split(" ") : [];
    if (ids.length === 0) return;
    let live = true;
    void (async () => {
      const lines = await Promise.all(
        ids.map(async (id): Promise<[string, string]> => {
          await loadThreads(id).catch(() => ({}));
          const ft = await getFulltext(id).catch(() => null);
          const chapters = await loadChapterTable(id, ft, []).catch(() => null);
          return [id, lessonNote(getBookThread(id), chapters)];
        }),
      );
      if (live) setLessonNotes(Object.fromEntries(lines));
    })();
    return () => {
      live = false;
    };
  }, [pdfIds]);

  const tap = useCallback(
    async (m: ShelfMaterial): Promise<void> => {
      // Nothing is tappable before the shelf knows what is on the device: a tap
      // then would download a book that is already here.
      if (onDevice === null) return;
      const action = materialTap(m, can);
      if (action.kind === "unavailable") return props.onSay(action.why);
      const opened: PhoneBookOpen = {
        bookId: (m.bookId ?? "") as string,
        name: m.title,
        topicId: topic.id,
        path: m.file.path,
      };
      if (action.kind === "open") return props.onOpenBook(opened);
      if (action.kind === "lesson") return props.onOpenLesson(opened);
      setDownloading(action.bookId);
      setProgress(null);
      try {
        await fetchBook(action.bookId, (received, total) => setProgress({ received, total }));
        await readOnDevice();
        setCoverRevision((n) => n + 1);
        const door = action.then === "lesson" ? props.onOpenLesson : props.onOpenBook;
        door({ ...opened, bookId: action.bookId });
      } catch (e) {
        console.warn("failed to download the book", e);
        props.onSay(downloadFailureLine(e));
      } finally {
        setDownloading(null);
        setProgress(null);
      }
    },
    [can, onDevice, props, readOnDevice, topic.id],
  );

  const importBook = useCallback(async (): Promise<void> => {
    if (!(await licenseGate.requireImportSlot())) return;
    setImporting(true);
    let bookId: string;
    try {
      const result = await importEpub(topic.id);
      if (result.kind === "cancelled") return;
      if (result.kind === "refused") return props.onSay(result.why);
      bookId = result.bookId;
      await props.onImported();
      const importedName =
        result.path.split(/[\\/]/).pop()?.replace(/\.(epub|pdf)$/i, "") || result.path;
      void bookPrep.promptAfterImport(result.bookId, importedName);
    } catch (e) {
      console.warn("failed to import the book", e);
      return props.onSay(e instanceof Error ? e.message : t("phone.shelf.importFailed"));
    } finally {
      setImporting(false);
    }
    const line = await uploadImported(bookId);
    if (line) props.onSay(line);
  }, [props, t, topic.id]);

  return (
    <div ref={surface} className="contents">
      <ShelfPage
        title={topic.name}
        sub={fileCountLabel(topic.files.length)}
        backLabel={t("phone.shelf.libraryLabel")}
        onBack={props.onBack}
        className={cn(SHELF_SURFACE, props.transitionClass)}
      >
        {materials.length === 0 && (
          <p className="mx-0 mt-0 mb-4 text-[14px] text-faint-foreground">{t("phone.shelf.nothingFiled")}</p>
        )}
        <ul className={`${LIBRARY_GRID} grid-cols-2`}>
          {books.map((m, i) => {
            const isDownloading = downloading === m.bookId;
            const isCloud = onDevice !== null && !m.onDevice && m.filed && m.format !== "unknown";
            const percent = isDownloading && progress && progress.total > 0 ? downloadPercent(progress) : null;
            return (
              <li key={m.file.path} className={GRID_ITEM} style={staggerStyle(i)}>
                <button
                  data-hold={m.file.path}
                  className={cn(HOLD_CARD, HOLDABLE)}
                  onClick={() => void tap(m)}
                >
                  <span className="relative block">
                    <span className={cn("block transition-opacity duration-fast", isCloud && !isDownloading && "opacity-85")}>
                      <CoverBand tiles={singleCoverTile(m.file)} revision={coverRevision} />
                    </span>
                    {isCloud && !isDownloading && (
                      <span
                        aria-hidden="true"
                        data-cloud-badge=""
                        className="pointer-events-none absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full border border-glass-border bg-glass text-foreground shadow-raised backdrop-blur-sm"
                      >
                        <IconCloudDownload size={13} />
                      </span>
                    )}
                    {isDownloading && (
                      <span
                        aria-hidden="true"
                        data-download-progress=""
                        className="pointer-events-none absolute inset-x-0 bottom-0 block h-[3px] overflow-hidden bg-muted-strong/90"
                      >
                        <span
                          className={cn(
                            "block h-full rounded-r-full bg-accent-line transition-[width] duration-fast ease-standard",
                            percent === null && "w-1/2 animate-pulse motion-reduce:animate-none",
                          )}
                          style={percent !== null ? { width: `${percent}%` } : undefined}
                        />
                      </span>
                    )}
                  </span>
                  {/* Two lines, as on a topic's card: the phone draws no author
                      and no progress bar, so the desk's taller book label
                      would be a strip of empty card under them. */}
                  <span className={cn(CARD_LABEL, "pr-2.5")}>
                    <span className={BOOK_TITLE} title={m.file.name}>
                      {m.title}
                    </span>
                    <span className={m.format === "pdf" ? BOOK_READ_ROW : BOOK_READ}>
                      {/* The mark that says this one is taught, not read. A
                          word in the label strip rather than a ribbon on the
                          cover: the cover is artwork to all four edges
                          (shelf/cardStyles.ts). */}
                      {m.format === "pdf" && (
                        <span className="flex-none rounded-full bg-muted px-[6px] text-[10px] leading-[16px] font-medium tracking-[0.08em] text-accent-line uppercase">
                          {t("phone.shelf.lessonBadge")}
                        </span>
                      )}
                      <span className="truncate tabular-nums">
                        {materialNote(m, isDownloading, progress) ??
                          (m.format === "pdf" ? (lessonNotes[m.bookId as string] ?? "") : "")}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {/* Importing is the grid's last tile, not a key in the header:
              the top of the phone belongs to Lumen's row. */}
          <AddCard
            label={importing ? t("phone.shelf.importing") : t("library.screen.addBook")}
            title={t("phone.shelf.importEpub")}
            disabled={importing}
            index={books.length}
            onClick={() => void importBook()}
          />
        </ul>
        {articles.length > 0 && (
          <ListRowGroup density="comfortable" className={cn(ROW_LIST, "mt-6")}>
            {articles.map((m) => (
              <li key={m.file.path} data-hold={m.file.path} className={cn(ROW, HOLDABLE_ROW)}>
                <ListRow density="comfortable" className={ROW_NAME} onClick={() => void tap(m)}>
                  <span className="min-w-0 flex-1 truncate">{m.title}</span>
                  <span className="flex-none text-[12px] tabular-nums text-faint-foreground">
                    {materialNote(m, downloading === m.bookId, progress) ?? m.line}
                  </span>
                </ListRow>
              </li>
            ))}
          </ListRowGroup>
        )}
      </ShelfPage>
      <HoldLayer hold={hold} />
    </div>
  );
}

// What a hold on one of a topic's files is about (hold-menu.ts).
function materialSubject(topic: Topic, m: ShelfMaterial): HoldSubject {
  return {
    kind: "file",
    topicId: topic.id,
    topicName: topic.name,
    file: m.file,
    title: m.title,
    article: m.article,
  };
}
