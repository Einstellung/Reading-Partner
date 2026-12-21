// Live wiring of the memory round (round.ts): the real clock, sync's first
// pass, the turn registry, the window's lifecycle, and memory's two passes.

import { realTimers } from "../legion/durable/observable-run";
import { stallWatches } from "../legion/durable/stall";
import { runDreamIfOwed } from "../memory/dream/live";
import { repairOverturnedKnownsNow } from "../memory/live/statements";
import { sweepProseConflictsNow } from "../memory/adjudicate/live";
import { observeAppExit, observeAppLifecycle } from "../platform/app/lifecycle";
import { firstSyncPassSettled, markSyncEdge } from "../platform/sync";
import { createMemoryRound, type MemoryRound } from "./round";

let round: MemoryRound | null = null;

/**
 * Start this device's memory round. Both shells call it once on the way up
 * (useBackgroundServices); every device runs it.
 */
export function startMemoryRound(): void {
  round ??= createMemoryRound({
    edge: markSyncEdge,
    synced: firstSyncPassSettled,
    foreground: () => document.visibilityState === "visible",
    turnRunning: () => stallWatches().activity().live > 0,
    // The known-statement repair rides the same gate as the dream: after the
    // first sync pass, in front, with no turn running. It writes only when a
    // contradiction is on disk (memory/statements/repair.ts).
    dream: async () => {
      await repairOverturnedKnownsNow();
      return runDreamIfOwed();
    },
    sweep: () => sweepProseConflictsNow(),
    setTimer: realTimers.setTimer,
    onForeground: (cb) => {
      observeAppLifecycle(window, { onForeground: cb, onBackground: () => {} });
    },
    onExit: (cb) => observeAppExit(window, cb),
  });
  round.start();
}
