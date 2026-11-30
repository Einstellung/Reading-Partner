// Upkeep every device does for its own disk while the reader is using it, on
// the schedule's clock.
//
// A schedule (schedule.ts) is one machine's hour and ends in a wake bell for
// the soul. An upkeep job is the other shape: every device owes it for its own
// disk, nobody is elected and nothing is rung — the tick calls it. The ledger
// fold and the housekeeper are the two (src/housekeeper, docs/80).
//
// No time of day: a job runs once after each start of the app and then every
// UPKEEP_INTERVAL_MS while the app is up, so it happens on the device in the
// reader's hand rather than at an hour nobody has the app open. When it last
// ran is kept in memory, not on disk: a new process owes it once.

/** How often an upkeep job runs again while the app stays up. */
export const UPKEEP_INTERVAL_MS = 60 * 60_000;

export interface UpkeepJob {
  id: string;
  /** A rejection is logged and waits for the next interval. */
  run(): Promise<void>;
}

const jobs = new Map<string, UpkeepJob>();

/** Register an upkeep job. The same id again replaces it. Returns the undo. */
export function registerUpkeepJob(job: UpkeepJob): () => void {
  jobs.set(job.id, job);
  return () => {
    if (jobs.get(job.id) === job) jobs.delete(job.id);
  };
}

export function registeredUpkeepJobs(): UpkeepJob[] {
  return [...jobs.values()];
}

/**
 * The jobs owed now: never run in this process, or last run at least
 * `intervalMs` ago. Pure. In the order given, which is the order registered.
 */
export function dueJobs(
  list: readonly UpkeepJob[],
  lastRunAt: ReadonlyMap<string, number>,
  now: number,
  intervalMs = UPKEEP_INTERVAL_MS,
): UpkeepJob[] {
  return list.filter((job) => {
    const last = lastRunAt.get(job.id);
    return last === undefined || now - last >= intervalMs;
  });
}
