// The Retell section of a topic (docs/31, "界面"): the retells being prepared under
// this topic, each one openable back into its own retell conversation.
//
// A row says how far its retell has got and nothing else. What comes out of a
// retell is the talk note (docs/44), and the note is opened from the topic's
// Rehearsal section, so there is no second product to show here.

import { useCallback, useEffect, useState } from "react";
import { useT } from "../../../../i18n";
import { logEvent } from "../../../../platform/app/events";
import type { Topic } from "../../../../platform/app/topics";
import { deleteRetellWithTalk } from "../../../../reading/delete/delete-retell";
import {
  createRetell,
  listRetellsForTopic,
  retellCandidates,
  retellRows,
  retellSummary,
  type MaterialCandidate,
  type RetellRow,
} from "../../../../reading/retell";
import { IconRetell } from "../../base/icons";
import { Button } from "../../ui/button";
import { ListRow, ListRowGroup } from "../../ui/list-row";
import { EmptyState } from "../../ui/empty-state";
import { Skeleton } from "../../ui/skeleton";
import CardMenu from "../../shelf/CardMenu";
import { displayFileTitle } from "../../shelf/file-title";
import ConfirmDestructiveDialog from "../../common/ConfirmDestructiveDialog";
import { settleDelete } from "../../common/settle-delete";
import NewRetellDialog from "./NewRetellDialog";

// The rows are ListRows of the comfortable density (ui/list-row.tsx) in a
// ListRowGroup, which draws the hairlines; the row's frame holds the row and
// the controls beside it.
const LIST = "mb-4 overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised";
const ROW = "flex items-center gap-2 pr-2";
const ROW_NAME = "flex-1 flex-col items-start justify-center gap-0.5";

export default function RetellSection(props: {
  topic: Topic;
  onOpenRetell: (retellId: string) => void;
}) {
  const t = useT();
  const { topic, onOpenRetell } = props;
  // null while loading; [] when this topic has no retells.
  const [rows, setRows] = useState<RetellRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<RetellRow | null>(null);
  const [candidates, setCandidates] = useState<MaterialCandidate[]>([]);

  const load = useCallback(
    async () => retellRows(await listRetellsForTopic(topic.id)),
    [topic.id],
  );
  const refresh = useCallback(async () => setRows(await load()), [load]);

  // Both outcomes are dropped once the topic has changed: a read for the topic
  // just left can finish after the one for the topic now shown.
  useEffect(() => {
    let cancelled = false;
    setRows(null);
    void load().then(
      (r) => {
        if (!cancelled) setRows(r);
      },
      () => {
        if (!cancelled) setRows([]);
      },
    );
    void retellCandidates(topic, displayFileTitle).then((c) => {
      if (!cancelled) setCandidates(c);
    });
    return () => {
      cancelled = true;
    };
  }, [topic, load]);

  const create = useCallback(
    async (bookIds: string[]) => {
      setError(null);
      try {
        const picked = candidates.filter((c) => bookIds.includes(c.bookId));
        const retell = await createRetell(
          topic.id,
          picked.map(({ bookId, title }) => ({ bookId, title })),
        );
        onOpenRetell(retell.id);
      } catch (e) {
        setError(e instanceof Error ? e.message : t("library.retell.startFailed"));
      }
    },
    [candidates, topic.id, onOpenRetell, t],
  );

  return (
    <>
      {error && <p className="mt-0 mb-3 text-sm text-destructive">{error}</p>}

      {rows === null ? (
        <div
          className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised"
          aria-hidden="true"
          data-placeholder="retells"
        >
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2 border-b border-border-subtle px-4 py-3.5 last:border-b-0">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-border-soft bg-card shadow-raised">
          <EmptyState
            icon={<IconRetell size={26} />}
            title={t("library.section.retell")}
            description={t("library.retell.emptyBlurb")}
            action={
              <Button size="lg" className="rounded-xl px-5" onClick={() => setCreating(true)}>
                {t("library.retell.newRetellButton")}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <ListRowGroup density="comfortable" className={LIST}>
            {rows.map((row) => (
              <li key={row.id} className={ROW}>
                <ListRow
                  density="comfortable"
                  className={ROW_NAME}
                  onClick={() => {
                    logEvent(topic.id, "talk-open", { retellId: row.id });
                    onOpenRetell(row.id);
                  }}
                >
                  <span className="truncate text-body font-medium text-foreground">{row.name}</span>
                  <span className="text-xs text-muted-foreground">{retellSummary(row)}</span>
                </ListRow>
                <CardMenu
                  label={t("library.card.actionsFor", { name: row.name })}
                  items={[
                    {
                      label: t("library.retell.deleteMenuItem"),
                      destructive: true,
                      onSelect: () => setDeleting(row),
                    },
                  ]}
                />
              </li>
            ))}
          </ListRowGroup>
          <Button variant="outline" className="rounded-xl" onClick={() => setCreating(true)}>
            {t("library.retell.newRetellButton")}
          </Button>
        </>
      )}

      {deleting && (
        <ConfirmDestructiveDialog
          title={t("library.deleteTitle", { name: deleting.name })}
          description={t("library.retell.deleteDescription")}
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          onConfirm={() => {
            setError(null);
            void settleDelete({
              act: () => deleteRetellWithTalk(deleting.id),
              refresh,
              failed: t("library.deleteFailed", { name: deleting.name }),
              onFail: setError,
            });
          }}
        />
      )}

      {creating && (
        <NewRetellDialog
          open
          onOpenChange={setCreating}
          candidates={candidates}
          onConfirm={(ids) => void create(ids)}
        />
      )}
    </>
  );
}
