// The memory round: what every device — desktop, iPad and phone — asks itself
// every five minutes, on the way up and whenever it comes back to the front.
//
// Two things ride it, both memory's. The dream (observations to statements,
// docs/48) runs while the reader is using the app, on the device in their hand:
// only while the app is in front, once this start's or this return's first sync
// pass has landed (so what another device's dream already read is known), and
// only while no turn is running. Whether one is owed at all — enough unread
// observations, and the gap since the last attempt — is the dream's own
// question (memory/dream/live.ts). The prose conflict sweep (docs/59 §6) runs
// on every check: it only creates pending runs, keyed by content, and whichever
// device's runner sees one first settles it.
//
// The timer, the lifecycle edges, the sync and turn signals and the two passes
// are injected; live.ts binds them.

// How often the round re-asks. Only a hint: what is owed comes from the stores
// and the recorded state, never from the timer having fired, so a tick that a
// suspended process never ran costs lateness and nothing else.
export const ROUND_TICK_MS = 5 * 60_000;

// While the dream is held back by a turn or by the first sync pass, how soon
// the round asks again. Sooner than the tick, because on a phone the window
// between the reader's last question and the app going away is minutes.
export const ROUND_RETRY_MS = 60_000;

export interface MemoryRoundDeps {
  /** The app came back to the front: the sync pass to wait for starts over. */
  edge(): void;
  /** The first sync pass since the last start or return has finished, or there is no sync. */
  synced(): boolean;
  /** The app is in front. */
  foreground(): boolean;
  /** A turn is running (legion/durable/stall.ts activity). */
  turnRunning(): boolean;
  /** One dream, if one is owed. Owns its own gate (memory/dream/gate.ts). Never throws. */
  dream(): Promise<unknown>;
  /** One look for parked prose copies. Never throws, never calls a model. */
  sweep(): Promise<unknown>;
  setTimer(ms: number, cb: () => void): () => void;
  onForeground(cb: () => void): void;
  onExit(cb: () => void): void;
}

export interface MemoryRound {
  /** Check now, then on the timer and on every return to the foreground. Idempotent. */
  start(): void;
  /** One check. Never rejects. True when the dream was held back. */
  check(): Promise<boolean>;
}

export function createMemoryRound(deps: MemoryRoundDeps): MemoryRound {
  let started = false;
  let stopped = false;
  let cancelTimer: (() => void) | null = null;

  // Never rejects. A check that throws is a dream that is late, and it must not
  // take the schedule down with it.
  async function check(): Promise<boolean> {
    let held = false;
    try {
      // In the background nothing is held: the return to the front checks again.
      if (deps.foreground()) {
        if (deps.synced() && !deps.turnRunning()) await deps.dream();
        else held = true;
      }
    } catch (e) {
      console.warn("the memory round's dream check failed", e);
    }
    await deps.sweep();
    return held;
  }

  // The wake is a hint and nothing more, so a tick a suspended process never ran
  // costs lateness, and coming back to the foreground asks again regardless.
  function schedule(held: boolean): void {
    if (stopped) return;
    cancelTimer?.();
    cancelTimer = deps.setTimer(held ? ROUND_RETRY_MS : ROUND_TICK_MS, () => {
      cancelTimer = null;
      void check().then(schedule);
    });
  }

  function start(): void {
    if (started) return;
    started = true;
    // The edge that catches a device whose timers stopped while it was away — a
    // laptop shut overnight, a phone in a pocket, a dream cut off when iOS sent
    // the app to the background.
    deps.onForeground(() => {
      deps.edge();
      void check().then(schedule);
    });
    // Nothing is in flight to unwind here; what the cancel is for is the tick
    // that would otherwise land in the middle of a quit.
    deps.onExit(() => {
      stopped = true;
      cancelTimer?.();
      cancelTimer = null;
    });
    // The first check runs now rather than at the first wake. The process's own
    // start is the first edge, so nothing is marked here.
    void check().then(schedule);
  }

  return { start, check };
}
