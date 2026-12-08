// Today — the app's home on a tablet or desktop (docs/51): the book to resume
// and the shelf. Not a dashboard: two things, in the order a session uses them.
//
// The book to resume is the hero (HomeHero.tsx), with Lumen peeking out from
// behind its cover; the shelf's topics follow.
//
// Rendering and event binding only. The lines are in today.ts.

import { useMemo, useState } from "react";
import type { FileRef, Topic } from "../../../platform/app/topics";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { IconBooks, IconPlus } from "../base/icons";
import { cn } from "../lib/utils";
import AddCard from "./AddCard";
import NameDialog from "../common/NameDialog";
import TopicCard from "./TopicCard";
import { HomeHero } from "./HomeHero";
import { CARD_LABEL, LIBRARY_GRID, SHELF_CARD, SHELF_FILL_COLUMNS } from "./cardStyles";
import { displayFileTitle } from "./file-title";
import { shelfOrder } from "./topic-shelf";
import { useBookMeta } from "./use-book-meta";
import { useT } from "../../../i18n";
import { PAGE_SECTION } from "../base/page-layout";
import PageScaffold from "../base/PageScaffold";

export function Vestibule({
  continueBook,
  topics,
  onContinue,
  onOpenLibrary,
  onOpenTopic,
  onCreateTopic,
  lumenRef,
  bubbleRef,
}: {
  // The book to resume, null when there is none, and undefined while the library
  // has not been read — "Nothing open yet" is a claim about a shelf nobody has
  // looked at.
  continueBook: { file: FileRef; topicName: string } | null | undefined;
  // The shelf, or null while it is being read.
  topics: Topic[] | null;
  onContinue: () => void;
  onOpenLibrary: () => void;
  onOpenTopic: (topic: Topic) => void;
  onCreateTopic: (name: string) => void;
  // Where Lumen and his bubble stand on the hero (companion/home-lumen.ts).
  lumenRef?: (el: HTMLElement | null) => void;
  bubbleRef?: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const [creating, setCreating] = useState(false);
  const shelf = topics ? shelfOrder(topics) : [];
  const file = continueBook?.file ?? null;
  const meta = useBookMeta(file);
  const book = useMemo(
    () => (continueBook ? { file: continueBook.file, title: displayFileTitle(continueBook.file.name) } : continueBook),
    [continueBook],
  );

  return (
    // The page every top-level screen wears (base/PageScaffold.tsx). No visible
    // title or date: the hero is the page's head, and the sidebar says which
    // page this is; the name is there for screen readers. It comes up with the
    // other top-level screens (animate-screen-in).
    <PageScaffold className="animate-screen-in" title={t("shell.vestibule.title")} titleHidden>
      <HomeHero
        layout="wide"
        book={book}
        meta={meta}
        onContinue={onContinue}
        onOpenLibrary={onOpenLibrary}
        lumenRef={lumenRef}
        bubbleRef={bubbleRef}
      />

      <section className={PAGE_SECTION}>
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 text-headline font-semibold text-foreground">{t("shell.vestibule.yourTopics")}</h2>
          <Button
            variant="link"
            size="link"
            // 13px written out rather than text-ui: Button merges its classes
            // with tailwind-merge, which reads `text-ui` as a colour and drops
            // it in favour of the colour after it.
            className="text-[13px] text-muted-foreground underline-offset-4 can-hover:hover:text-foreground can-hover:hover:underline"
            onClick={onOpenLibrary}
          >
            {t("shell.vestibule.allTopics")}
          </Button>
        </div>
        {topics !== null && shelf.length === 0 ? (
          // No shelf yet: one panel that says what a topic is and makes the
          // first one, rather than a lone "+" in the corner of an empty row.
          <EmptyState
            className="mt-4 rounded-2xl border border-dashed border-border bg-card/50 py-10"
            icon={<IconBooks size={24} />}
            title={t("shell.vestibule.noTopics")}
            description={t("shell.vestibule.newTopicDescription")}
            action={
              <Button variant="soft" size="capsule" onClick={() => setCreating(true)}>
                <IconPlus size={16} />
                {t("shell.vestibule.newTopic")}
              </Button>
            }
          />
        ) : (
          <ul className={`${LIBRARY_GRID} ${SHELF_FILL_COLUMNS} mt-4`}>
            {topics === null ? (
              [0, 1, 2].map((i) => <TopicCardSkeleton key={i} />)
            ) : (
              <>
                {shelf.map((topic, i) => (
                  <TopicCard
                    key={topic.id}
                    topic={topic}
                    index={i}
                    onOpen={() => onOpenTopic(topic)}
                    // No card menu here: renaming and deleting are done where the
                    // topics are.
                  />
                ))}
                <AddCard
                  topic
                  label={t("shell.vestibule.newTopic")}
                  index={shelf.length}
                  onClick={() => setCreating(true)}
                />
              </>
            )}
          </ul>
        )}
      </section>

      {creating && (
        <NameDialog
          open
          onOpenChange={setCreating}
          title={t("shell.vestibule.newTopic")}
          description={t("shell.vestibule.newTopicDescription")}
          placeholder={t("shell.vestibule.newTopicPlaceholder")}
          confirmLabel={t("shell.vestibule.create")}
          onConfirm={onCreateTopic}
        />
      )}
    </PageScaffold>
  );
}

// A topic card whose shelf has not been read yet, the size of the real one.
function TopicCardSkeleton() {
  return (
    <li aria-hidden="true" data-placeholder="topic-card" className={cn(SHELF_CARD, "cursor-default")}>
      <Skeleton className="aspect-[3/4] w-full rounded-none" />
      <div className={CARD_LABEL}>
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="mt-2 h-3 w-2/5" />
      </div>
    </li>
  );
}
