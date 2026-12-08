// A topic's delete confirmation: the files only in this topic, listed, which go
// with it (docs/50). The words are shelf/topic-delete.ts; the files are counted
// when the dialog opens and counted again by deleteTopic when it runs. Mounted
// only while it is open, and shown once the count is in, so the list never
// appears under a finger already on its way to Delete.

import { useEffect, useState } from "react";

import { useT } from "../../../i18n";
import { listLibraryEntries, type LibraryEntry } from "../../../platform/app/library";
import type { FileRef, Topic } from "../../../platform/app/topics";
import { listFilesOnlyInTopic } from "../../../reading/delete/delete-book";
import { loadSavedArticles, savedArticlesForTopic } from "../../../reading/saved/saved-articles";
import { filesLeavingWithTopic } from "../../../reading/saved/kept-document";
import ConfirmDestructiveDialog from "../common/ConfirmDestructiveDialog";
import { topicDeleteWords } from "../shelf/topic-delete";

interface Counted {
  only: FileRef[];
  entries: Record<string, LibraryEntry>;
  saved: number;
}

export default function TopicDeleteDialog(props: {
  topic: Topic;
  topics: Topic[];
  onOpenChange(open: boolean): void;
  // The ids of the files to delete with the topic: every one only in it.
  onConfirm(alsoDeleteFiles: string[]): void;
}) {
  const t = useT();
  const { topic, topics } = props;
  const [counted, setCounted] = useState<Counted | null>(null);

  useEffect(() => {
    let cancelled = false;
    // A count that cannot be made lists nothing: the topic can still go, and
    // its files are left where they are.
    void Promise.all([
      listFilesOnlyInTopic(topics, topic.id).catch((): FileRef[] => []),
      listLibraryEntries().catch((): Record<string, LibraryEntry> => ({})),
      loadSavedArticles().catch(() => []),
    ]).then(([only, entries, saved]) => {
      if (!cancelled) {
        setCounted({
          // A kept article's document moves to Brief with its record, so it is
          // not one of the files that go.
          only: filesLeavingWithTopic(only, saved, topic.id),
          entries,
          saved: savedArticlesForTopic(saved, topic.id).length,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [topic.id, topics]);

  if (!counted) return null;
  const words = topicDeleteWords({
    topic,
    topics,
    only: counted.only,
    entries: counted.entries,
    savedArticles: counted.saved,
  });

  return (
    <ConfirmDestructiveDialog
      title={words.title}
      description={words.description}
      actionLabel={words.action}
      open
      onOpenChange={props.onOpenChange}
      onConfirm={() => props.onConfirm(counted.only.flatMap((f) => (f.hash ? [f.hash] : [])))}
    >
      {words.warning && (
        <div className="flex min-w-0 flex-col gap-3">
          <div className="min-w-0 overflow-hidden rounded-xl border border-border-soft bg-card">
            <div className="border-b border-border-subtle px-3.5 py-2 text-[11px] font-medium tracking-wider text-faint-foreground uppercase">
              {words.onlyCaption}
            </div>
            <ul className="m-0 max-h-48 min-w-0 list-none divide-y divide-border-subtle overflow-y-auto p-0">
              {words.rows.map((row) => (
                <li key={row.file.path} className="flex min-w-0 items-baseline gap-2 px-3.5 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{row.title}</span>
                  <span className="shrink-0 text-xs text-faint-foreground">
                    {row.kind === "Article" ? t("library.topicDelete.kindArticle") : row.kind}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="m-0 text-sm text-muted-foreground">{words.warning}</p>
        </div>
      )}
    </ConfirmDestructiveDialog>
  );
}
