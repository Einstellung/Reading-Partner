// The phone home screen (docs/ui/22, docs/70): the book last opened on any
// device as the hero (shelf/HomeHero.tsx), so the way back into a book is one
// tap from the screen the app opens on; then the topics as covers, ending in a row that opens the whole
// shelf. What is picked and in what order is in home-library.ts.

import { useMemo } from "react";

import { useT } from "../../../i18n";
import type { Topic } from "../../../platform/app/topics";
import { IconChevronRight } from "../base/icons";
import PageScaffold from "../base/PageScaffold";
import { staggerStyle } from "../base/motion";
import { Skeleton } from "../ui/skeleton";
import CoverBand from "../shelf/CoverBand";
import { HomeHero } from "../shelf/HomeHero";
import TopicCardButton from "../shelf/TopicCardButton";
import {
  BOOK_AUTHOR,
  BOOK_LABEL,
  BOOK_TITLE,
  GRID_ITEM,
  LIBRARY_GRID,
  SHELF_CARD,
  TOPIC_CARD_FACE,
} from "../shelf/cardStyles";
import { coverTiles, fileCountLabel } from "../shelf/topic-shelf";
import { useBookMeta } from "../shelf/use-book-meta";
import { cn } from "../lib/utils";
import { homeTopics, libraryTotalsLine } from "./home-library";
import type { ContinueBook } from "./shelf-list";

// The home's cards carry no menu, so the label strip takes back the room
// BOOK_LABEL keeps for one.
const HOME_LABEL = cn(BOOK_LABEL, "pr-2.5");

// The row under a grid that opens the whole shelf: the shelf card's surface,
// its press and its hover (cardStyles.ts).
const ALL_ROW =
  "group mt-3 flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-border-soft bg-card px-4 text-left shadow-raised " +
  "transition-spring press-spring active:bg-muted can-hover:hover:border-border can-hover:hover:shadow-raised-hover";

export default function PhoneHome({
  topics,
  continueBook,
  onContinue,
  onOpenTopic,
  onOpenLibrary,
  lumenRef,
  bubbleRef,
}: {
  // The topics, null while topics.json is being read.
  topics: Topic[] | null;
  // The book to continue, null when no EPUB has been opened yet, and undefined
  // while topics.json is being read.
  continueBook: ContinueBook | null | undefined;
  onContinue: (book: ContinueBook) => void;
  onOpenTopic: (topicId: string) => void;
  onOpenLibrary: () => void;
  // Where Lumen and his bubble stand on the hero (companion/home-lumen.ts).
  lumenRef?: (el: HTMLElement | null) => void;
  bubbleRef?: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const meta = useBookMeta(continueBook?.file ?? null);
  const hero = useMemo(
    () => (continueBook ? { file: continueBook.file, title: continueBook.title } : continueBook),
    [continueBook],
  );

  // The book being read is the hero, so the covers are the topics alone.
  const shownTopics = topics ? homeTopics(topics) : [];

  return (
    // The page every top-level screen wears (base/PageScaffold.tsx). No visible
    // title or date: Lumen's row and the hero are the page's head; the name is
    // there for screen readers.
    <PageScaffold className="animate-page-fade" title={t("shell.vestibule.title")} titleHidden>
      <HomeHero
        layout="phone"
        book={hero}
        meta={meta}
        onContinue={() => continueBook && onContinue(continueBook)}
        onOpenLibrary={onOpenLibrary}
        lumenRef={lumenRef}
        bubbleRef={bubbleRef}
      />

      <section className="mt-10">
        <h2 className="m-0 mb-3 text-[15px] font-semibold text-foreground">{t("shell.vestibule.yourTopics")}</h2>
        {topics === null ? (
          <CoverSkeleton />
        ) : shownTopics.length === 0 ? (
          <>
            <p className="m-0 text-[14px] leading-relaxed text-faint-foreground">{t("phone.home.libraryBlurb")}</p>
            <AllRow name={t("phone.home.allTopics")} count={libraryTotalsLine(topics)} onClick={onOpenLibrary} />
          </>
        ) : (
          <>
            <ul className={cn(LIBRARY_GRID, "grid-cols-2")}>
              {shownTopics.map((topic, i) => (
                <li key={topic.id} className={GRID_ITEM} style={staggerStyle(i)}>
                  <TopicCardButton onClick={() => onOpenTopic(topic.id)}>
                    <span className={TOPIC_CARD_FACE}>
                      <CoverBand tiles={coverTiles(topic)} />
                      <span className={HOME_LABEL}>
                        <span className={BOOK_TITLE}>{topic.name}</span>
                        <span className={BOOK_AUTHOR}>{fileCountLabel(topic.files.length)}</span>
                      </span>
                    </span>
                  </TopicCardButton>
                </li>
              ))}
            </ul>
            <AllRow name={t("phone.home.allTopics")} count={libraryTotalsLine(topics)} onClick={onOpenLibrary} />
          </>
        )}
      </section>
    </PageScaffold>
  );
}

// What a section shows while its books are being read: four card shapes.
function CoverSkeleton() {
  return (
    <div className={cn(LIBRARY_GRID, "grid-cols-2")} aria-hidden="true" data-placeholder="covers">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={cn(SHELF_CARD, "cursor-default")}>
          <Skeleton className="aspect-[3/4] w-full rounded-none" />
          <div className={HOME_LABEL}>
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="mt-2 h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function AllRow(props: { name: string; count: string; onClick: () => void }) {
  return (
    <button className={ALL_ROW} onClick={props.onClick}>
      <span className="min-w-0">
        <span className="block text-body leading-snug font-medium text-foreground">{props.name}</span>
        <span className="mt-px block truncate text-caption text-faint-foreground">{props.count}</span>
      </span>
      <span
        className="flex flex-none text-accent-line transition-spring can-hover:group-hover:translate-x-0.5"
        aria-hidden="true"
      >
        <IconChevronRight size={18} />
      </span>
    </button>
  );
}
