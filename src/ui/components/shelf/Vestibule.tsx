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
import AddCard from "./AddCard";
import NameDialog from "../common/NameDialog";
import TopicCard from "./TopicCard";
import { HomeHero } from "./HomeHero";
import { LIBRARY_GRID, PAGE_COLUMN } from "./cardStyles";
import { displayFileTitle } from "./file-title";
import { SHELF_GRID_COLUMNS, shelfOrder } from "./topic-shelf";
import { useBookMeta } from "./use-book-meta";
import { useT } from "../../../i18n";

// The column every page beside the sidebar is set in, 32px top and bottom.
const PAGE = `${PAGE_COLUMN} py-8`;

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
    <div className={PAGE}>
      {/* Named for screen readers only: Lumen's row is the page's one visible
          header, and the sidebar shows which page this is. */}
      <h1 className="sr-only">{t("shell.vestibule.title")}</h1>
      <HomeHero
        layout="wide"
        book={book}
        meta={meta}
        onContinue={onContinue}
        onOpenLibrary={onOpenLibrary}
        lumenRef={lumenRef}
        bubbleRef={bubbleRef}
      />

      <div className="mt-16">
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 text-[15px] font-semibold text-foreground">{t("shell.vestibule.yourTopics")}</h2>
          <Button
            variant="link"
            size="link"
            className="text-[13px] text-muted-foreground underline-offset-4 can-hover:hover:underline"
            onClick={onOpenLibrary}
          >
            {t("shell.vestibule.allTopics")}
          </Button>
        </div>
        <ul className={`${LIBRARY_GRID} mt-3 ${SHELF_GRID_COLUMNS}`}>
          {shelf.map((topic) => (
            <TopicCard
              key={topic.id}
              topic={topic}
              onOpen={() => onOpenTopic(topic)}
              // No card menu here: renaming and deleting are done where the
              // topics are.
            />
          ))}
          <AddCard topic label={t("shell.vestibule.newTopic")} onClick={() => setCreating(true)} />
        </ul>
      </div>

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
    </div>
  );
}
