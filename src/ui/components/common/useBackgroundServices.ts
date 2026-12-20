// The process-level services both shells (App, PhoneApp) start once they are
// up: account sync and the shelf's pull route, the soul's inbox, legion's
// runner, the schedule's clock, the memory round, the soul's session, and the
// stall watch. Beside useShellBootstrap
// rather than inside it because these start later, once the shell has the
// shelf refresh the pull route calls.
//
// What stays in the shells: the distillation sweeps, which need the shell's own
// answer to which thread is still being written.

import { useEffect } from "react";
import type { Shell } from "../../../platform/app/shell";
import { observeAppLifecycle } from "../../../platform/app/lifecycle";
import { loadSettings, type Settings } from "../../../platform/app/settings";
import { firstSyncPassSettled, initSync, markSyncEdge, TICK_MS } from "../../../platform/sync";
import { registerPullRoute } from "../../../platform/sync/pull-routes";
import { doorPlace, openDoorTurn, startBellWatch } from "../../../soul";
import { removeOldSessions } from "../../../legion/durable/harness";
import { readingDurable, startReadingDurable } from "../../../reading/turn/durable-runtime";
import { COACH_PLACE, coachPlace } from "../../../reading/rehearsal";
import { RETELL_PLACE, retellPlace } from "../../../reading/retell";
import { appToolCatalog } from "./durable-catalog";
import { buildRenderVisualTool } from "../../../visuals/tool";
import { startRunner } from "../../../legion/runner/runner";
import { SCHEDULE_TICK_MS, startScheduleClock } from "../../../legion/schedule";
import { startMemoryRound } from "../../../presence/live";
import { watchAppAwayForStalls } from "../../../legion/durable/stall";
import { purgeLegacyChapterNotes } from "../../../reading/prep/chapters/purge";
import { settleDeletions } from "../../../reading/delete/settle";
import { SHELF_PULL_ROUTE } from "../../../reading/pull-routes";

export function useBackgroundServices({
  form,
  settingsRef,
  onShelfPulled,
}: {
  // "phone": the books channel stays off, since nothing on that shell can open
  // a PDF (docs/22).
  form: Shell;
  // Read on every bell, so the watch is started once and never rebound.
  settingsRef: { readonly current: Settings };
  // Redraws the shelf when a pull rewrites topics.json or library.json. Must be
  // stable: a new identity re-registers the route.
  onShelfPulled: () => void;
}): void {
  // Account sync (docs/13): start the engine if the user is signed in with
  // auto-sync on, and redraw the shelf when a pull rewrites what it is made of.
  // Everything else a pull touches has a route of its own (platform/sync/
  // pull-routes.ts): the per-book caches are platform's, settings.json is the
  // shared bootstrap's, and the kept articles are the shells'.
  useEffect(() => {
    // Once, on the way up: the chapter notes written before this was a
    // chapter-spine pass are deleted from here and queued for deletion from
    // Drive. After initSync, so the queue is written to the state file that was
    // just read rather than to the placeholder it replaced.
    void initSync(form)
      .catch((e) => console.warn("sync init failed", e))
      .finally(() => void purgeLegacyChapterNotes());
    // A deletion log pulled from another device is finished here — the shelf
    // entry, the blob and the caches of a book it names, the row of a topic —
    // before the shelf redraws (reading/delete/settle.ts).
    return registerPullRoute({
      ...SHELF_PULL_ROUTE,
      onPulled: () => {
        void settleDeletions()
          .catch((e) => console.warn("settling deletions skipped", e))
          .finally(() => onShelfPulled());
      },
    });
  }, [form, onShelfPulled]);

  // The soul's inbox (docs/55). Whatever legion has to tell it arrives on the
  // same beat as the pull: a look on the way up and one every tick after, which
  // costs a directory listing when there is nothing in it. A bell that is there
  // starts a turn the reader did not start, and the soul decides what, if
  // anything, to say about it. The phone runs no heavy work of its own, but a
  // run it delegated to the desktop rings its bell there too, through the
  // conversation the two devices share.
  useEffect(
    () => startBellWatch({ settings: () => settingsRef.current, intervalMs: TICK_MS }),
    [],
  );

  // What legion owes, on the same beat (docs/55). The poll looks at the table
  // before it looks at the disk, so a device with no worker for anything pays
  // nothing. A pending synced run goes to whichever device looks first, and the
  // poll waits for this start's or this return's first sync pass so that a run
  // another device already took is seen as taken.
  useEffect(() => startRunner({ intervalMs: TICK_MS, ready: firstSyncPassSettled }), []);

  // The schedule's clock (docs/55, docs/80): the wake bells and the upkeep jobs
  // every device owes its own disk — the ledger fold and the housekeeper, once
  // after start-up and then hourly. The jobs wait for the first sync pass, so
  // they never compete with the reader's first question.
  useEffect(
    () =>
      startScheduleClock({
        intervalMs: SCHEDULE_TICK_MS,
        target: window,
        ready: firstSyncPassSettled,
        edge: markSyncEdge,
      }),
    [],
  );

  // The memory round (src/presence): the dream on the device in use, once
  // enough observations are unread, and the prose conflict sweep. Every device
  // runs it.
  useEffect(() => startMemoryRound(), []);

  // The old runtime's session directory goes on the first start after the
  // upgrade (docs/soul/87, phase 4).
  useEffect(() => {
    removeOldSessions().catch((e: unknown) => console.warn("the old session directory could not be removed", e));
    // Book, door, coach and retell turns run on the durable runtime (docs/soul/87); opening it sorts out what
    // the last process left running before anything resumes.
    startReadingDurable(appToolCatalog, () => ({
      door: doorPlace({
        openDesk: async (origin, context) => {
          const turn = await openDoorTurn({
            settings: await loadSettings(),
            threadId: origin.threadId,
            date: origin.date,
            ...(context.abortSignal ? { signal: context.abortSignal } : {}),
            tools: [buildRenderVisualTool({ threadId: origin.threadId })],
          });
          return turn?.tools ?? [];
        },
      }),
      [COACH_PLACE]: coachPlace(),
      [RETELL_PLACE]: retellPlace(),
    })).catch((e: unknown) => console.warn("the durable runtime could not be opened", e));
    return observeAppLifecycle(window, {
      onForeground: () => {
        void readingDurable()?.catch((e: unknown) => console.warn("the durable runtime could not be opened", e));
      },
      onBackground: () => {},
    });
  }, []);

  // Where the app is, for the turns that are streaming (legion/durable/stall.ts).
  // iOS freezes the process moments after it is switched away and the stream
  // that was being read does not survive it; coming back is when a turn still
  // holding the lane has to be cut loose.
  useEffect(() => watchAppAwayForStalls(window), []);
}
