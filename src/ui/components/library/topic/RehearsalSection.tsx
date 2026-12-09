// The Rehearsal section of a topic (docs/44, "入口"): every talk under this
// topic that can be given out loud, and the door into giving it.
//
// A retell's talk is listed from the retell, and the rehearsal behind it is made
// the first time it is given. Which is why pressing a row goes through
// rehearsalForRetell rather than creating something here: the Rehearse button on
// the retell's own header lands on the same call, and the two doors must not
// leave two histories behind.
//
// The join and the wording are rehearsalRows/rehearsalSummary in
// reading/rehearsal; what is left here is the reads, the presses and the list.

import { useCallback, useEffect, useState } from "react";
import { useT } from "../../../../i18n";
import type { Topic } from "../../../../platform/app/topics";
import {
  deleteRehearsal,
  listRehearsalsForTopic,
  listAllRehearsals,
  loadRehearsalRuns,
  rehearsalForRetell,
  rehearsalRows,
  rehearsalSummary,
  type ArrangedRetell,
  type Rehearsal,
  type RehearsalRow,
  type RunCount,
} from "../../../../reading/rehearsal";
import { listTalkOutlinesForTopic } from "../../../../reading/talk";
import { listRetellsForTopic } from "../../../../reading/retell";
import { IconRehearse } from "../../base/icons";
import { Button } from "../../ui/button";
import { ListRow, ListRowGroup } from "../../ui/list-row";
import { EmptyState } from "../../ui/empty-state";
import { Skeleton } from "../../ui/skeleton";
import CardMenu from "../../shelf/CardMenu";
import ConfirmDestructiveDialog from "../../common/ConfirmDestructiveDialog";
import { settleDelete } from "../../common/settle-delete";

// The rows are ListRows of the comfortable density (ui/list-row.tsx) in a
// ListRowGroup, which draws the hairlines; the row's frame holds the row and
// the controls beside it.
const LIST = "mb-4 overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised";
const ROW = "flex items-center gap-2 pr-2";
const ROW_NAME = "flex-1 flex-col items-start justify-center gap-0.5";

export default function RehearsalSection(props: {
  topic: Topic;
  // Bumped by the shell when a pass has been recorded, so the counts below are
  // read again at the one moment they change.
  reloadKey: number;
  onStart: (rehearsal: Rehearsal) => void;
  // Open the talk's conversation without giving a pass first.
  onTalk: (outlineId: string) => void;
}) {
  const t = useT();
  const { topic, reloadKey, onStart, onTalk } = props;
  // null while loading; [] when this topic has nothing to rehearse.
  const [rows, setRows] = useState<RehearsalRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<RehearsalRow | null>(null);

  const load = useCallback(async () => {
    const [rehearsals, retells, outlines] = await Promise.all([
      listRehearsalsForTopic(topic.id),
      listRetellsForTopic(topic.id),
      listTalkOutlinesForTopic(topic.id),
    ]);
    // A retell is listed once it has arranged its talk (docs/44), which is what
    // an outline of its own says.
    const arranged = new Map<string, string>();
    for (const o of outlines) if (o.retellId) arranged.set(o.retellId, o.id);
    const withTalk: ArrangedRetell[] = [];
    for (const t of retells) {
      const outlineId = arranged.get(t.id);
      if (outlineId) withTalk.push({ retellId: t.id, name: t.name, outlineId });
    }
    // One read per rehearsal, of the index alone: what a pass said is a file of
    // its own (reading/rehearsal/store.ts), so a count here costs a few hundred
    // bytes a pass however long the talk was.
    //
    // A runs file that will not open costs its own count and nothing else: this
    // list never writes a run, and the rest of the section — every other talk
    // under the topic, and the door into this one — has no reason to go with it.
    const counts = new Map<string, RunCount>();
    for (const r of rehearsals) {
      const log = await loadRehearsalRuns(r.id).catch(() => null);
      if (!log) continue;
      const last = log.runs[log.runs.length - 1];
      counts.set(r.id, { runs: log.runs.length, lastRunAt: last ? last.startedAt : null });
    }
    return rehearsalRows(rehearsals, withTalk, counts);
  }, [topic.id]);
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
    return () => {
      cancelled = true;
    };
  }, [load, reloadKey]);

  // A row without an id is a retell's talk nobody has given yet: the object is
  // made now, which is the same call the retell's own Rehearse button makes.
  const start = useCallback(
    async (row: RehearsalRow) => {
      setError(null);
      setBusy(true);
      try {
        if (row.id) {
          const rehearsal = (await listAllRehearsals()).find((r) => r.id === row.id);
          if (!rehearsal) throw new Error(t("library.rehearsal.goneError"));
          onStart(rehearsal);
          return;
        }
        if (!row.retellId) throw new Error(t("library.rehearsal.noTalkError"));
        onStart(
          await rehearsalForRetell({
            topicId: topic.id,
            retellId: row.retellId,
            name: row.name,
          }),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : t("library.rehearsal.openFailed"));
      } finally {
        setBusy(false);
      }
    },
    [onStart, topic.id, t],
  );

  return (
    <>
      {error && <p className="mt-0 mb-3 text-sm text-destructive">{error}</p>}

      {rows === null ? (
        <div
          className="overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised"
          aria-hidden="true"
          data-placeholder="rehearsals"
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
            icon={<IconRehearse size={26} />}
            title={t("library.section.rehearsal")}
            description={t("library.rehearsal.emptyBlurb")}
          />
        </div>
      ) : (
        <ListRowGroup density="comfortable" className={LIST}>
          {rows.map((row) => (
            <li key={row.key} className={ROW}>
              <ListRow
                density="comfortable"
                className={ROW_NAME}
                disabled={busy}
                onClick={() => void start(row)}
              >
                <span className="truncate text-body font-medium text-foreground">{row.name}</span>
                <span className="text-xs text-muted-foreground">{rehearsalSummary(row)}</span>
              </ListRow>
              {/* The way back into the talk's conversation without giving a
                  pass first (docs/44): it spans every pass over this talk, so
                  a reply left unread after the last one is still there. */}
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onTalk(row.outlineId)}
              >
                {t("library.rehearsal.howItWent")}
              </Button>
              <Button variant="outline" size="sm" className="rounded-lg" disabled={busy} onClick={() => void start(row)}>
                {t("library.rehearsal.rehearseButton")}
              </Button>
              {row.id && (
                <CardMenu
                  label={t("library.card.actionsFor", { name: row.name })}
                  items={[
                    {
                      label: t("library.rehearsal.deleteMenuItem"),
                      destructive: true,
                      onSelect: () => setDeleting(row),
                    },
                  ]}
                />
              )}
            </li>
          ))}
        </ListRowGroup>
      )}

      {deleting?.id && (
        <ConfirmDestructiveDialog
          title={t("library.deleteTitle", { name: deleting.name })}
          description={t("library.rehearsal.deleteDescription")}
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          onConfirm={() => {
            setError(null);
            void settleDelete({
              act: () => deleteRehearsal(deleting.id as string),
              refresh,
              failed: t("library.deleteFailed", { name: deleting.name }),
              onFail: setError,
            });
          }}
        />
      )}
    </>
  );
}
