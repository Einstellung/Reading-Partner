// What has to be true before a dream starts in this process: no other run is
// already in flight, and the last attempt this process finished started at
// least DREAM_MIN_GAP_MS ago (schedule.ts).
//
// Pure, so it is testable. live.ts holds one gate for the process.
//
// It exists because of what 0.12 did on the owner's machine
// (docs/pitfall/210). The dream is asked for from three entry points of the
// memory round (src/presence/round.ts) — start-up, foreground and the
// five-minute tick — and the state file is written at the END of a run, so
// four calls inside 35 seconds all read "not run" and all four ran. Two of them
// wrote the same ten conclusions twice, once in each language. On the same
// launch the dream read observations that still had 8 hex ids and wrote
// statements whose evidence named them; the migration renamed every one of
// those files twenty seconds later, and every statement it had written pointed
// at nothing.

import { DREAM_MIN_GAP_MS } from "./schedule";

export interface DreamGate {
  // True when this caller may run, and then the caller owes a leave(). False
  // when another run is in flight or the last finished attempt is too recent —
  // and false means "not now", never "wait your turn": a queued second run
  // would do exactly what the four runs of 0.12 did.
  enter(now: number): boolean;
  // Ends the run enter() let through. `finished` marks an attempt made,
  // whatever the outcome was: a dream that failed has still had its look, and
  // the gap is between looks. A caller that turned back before looking, because
  // nothing was owed yet, passes false: it used nothing up, and the next check
  // must still be let through.
  leave(startedAt: number, finished: boolean): void;
}

// The last attempt is held in memory beside the state file rather than instead
// of it. The file is the gap across restarts; this is the one thing the file
// cannot be, which is correct between a run starting and that run's write
// landing — and it still holds when the write fails outright.
export function createDreamGate(): DreamGate {
  let running = false;
  let lastStartedAt: number | null = null;
  return {
    enter(now) {
      // Set before any await, which is what makes this a gate at all: two
      // callers on the same tick both reach here, and only the first finds
      // `running` false.
      if (running) return false;
      if (lastStartedAt !== null && now - lastStartedAt < DREAM_MIN_GAP_MS) return false;
      running = true;
      return true;
    },
    leave(startedAt, finished) {
      running = false;
      if (finished) lastStartedAt = startedAt;
    },
  };
}
