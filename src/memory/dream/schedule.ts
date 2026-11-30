// When a dream is owed, and what one device remembers between runs (docs/48).
//
// A dream runs while the reader is using the app, on the device they are using:
// once enough observations have arrived that no dream has read yet, and never
// sooner than DREAM_MIN_GAP_MS after the last attempt on this device. Which
// observations a dream has read is every device's record together (runs.ts), so
// a reader who moves from the iPad to the phone does not pay for a second dream
// over what the iPad already read. There is no time of day and no daily cap.
//
// Pure. live.ts reads the stores and the records and asks these.

import type { DreamOutcome } from "./run";

// The file lives at the root of AppData and is deliberately NOT in sync range.
// It is this device's own waterline: the input hash is what this device last
// finished on, and a copy from another device would say an input had been seen
// that this one may not have pulled yet. What every device has read is
// dream-runs/ (runs.ts). Losing this file costs one extra run.
export const DREAM_STATE_FILE = "dream-state.json";

export interface DreamState {
  // The materialized input the last run finished on (run.ts). Only an outcome
  // that advances the waterline writes it.
  lastInputHash: string | null;
  lastOutcome: DreamOutcome | null;
  // When the last attempt on this device started, whatever it ended in. The
  // gap below is measured from it.
  lastRunAt: number | null;
}

export const EMPTY_DREAM_STATE: DreamState = {
  lastInputHash: null,
  lastOutcome: null,
  lastRunAt: null,
};

// Observations no dream has read yet that make a run worth its cost.
export const DREAM_MIN_NEW = 5;

// The least time between two attempts on one device, a failed one included: a
// provider that is down costs one request per gap while the reader is in the
// app, not one per check.
export const DREAM_MIN_GAP_MS = 10 * 60_000;

/** Whether the last attempt on this device is far enough behind. */
export function dreamGapElapsed(lastRunAt: number | null, now: number): boolean {
  return lastRunAt === null || now - lastRunAt >= DREAM_MIN_GAP_MS;
}

/**
 * How many of the candidate observations (candidates.ts: nothing standing rests
 * on them) no device's dream has read yet.
 */
export function countUnread(candidateIds: readonly string[], read: ReadonlySet<string>): number {
  let n = 0;
  for (const id of candidateIds) if (!read.has(id)) n += 1;
  return n;
}

/** Whether a dream is owed: enough candidates no dream has read. */
export function isDreamOwed(candidateIds: readonly string[], read: ReadonlySet<string>): boolean {
  return countUnread(candidateIds, read) >= DREAM_MIN_NEW;
}
