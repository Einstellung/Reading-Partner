// When the background passes run and when they refuse to (docs/02 part 2): one
// pass at a time per subject, and one sweep at a time.
//
// The passes themselves are injected. Two passes over the same topic at once
// would each write back the meta they read before the other one wrote, and one
// of the two cursors would be lost — with no error, no log line, and nothing on
// screen. That is not a rule to keep only in live.ts, where the only way to
// reach it is a real model call.

import { SWEEP_INTERVAL_MS, selectDistillJob, type DistillJob, type SourceUnit, type TopicArrears } from "../observations/arrears";
import type { Shell } from "../../platform/app/shell";

/** Exponential backoff for a subject whose distillation pass failed. */
export const SWEEP_BACKOFF_BASE_MS = 30 * 60_000;
export const SWEEP_BACKOFF_MAX_MS = 6 * 60 * 60_000;

export function sweepSubjectKey(unit: SourceUnit): string {
  return unit.cursor === "distilledMarks" ? `marks:${unit.id}` : unit.id;
}

/** How a shell paces the timer half of the sweep. */
export interface SweepCadence {
  intervalMs: number;
  /** Skip a timer tick while the app is not in front. */
  foregroundOnly: boolean;
}

/**
 * Both shells sweep every SWEEP_INTERVAL_MS. The desktop does whatever the
 * window is doing; the phone only while it is in front: a backgrounded phone
 * gets seconds of runtime, and the return to the front sweeps anyway.
 */
export function sweepCadence(form: Shell): SweepCadence {
  return { intervalMs: SWEEP_INTERVAL_MS, foregroundOnly: form === "phone" };
}

// What set a pass going. Recorded on the event so a log can be read back — a
// topic whose observations only ever come from "hangup" is a topic the sweep is
// not reaching.
export type DistillTrigger =
  | "hangup"
  | "trim"
  | "timer"
  | "startup"
  | "foreground"
  | "book-switch"
  | "talk-exit";

// One pass at a time per subject: a thread id for a transcript pass,
// "marks:<bookId>" for a silent-marking pass. Every trigger goes through it, so
// the sweep cannot start a second pass over what a hangup is already distilling.
export interface DistillGate {
  // Whether any pass is in flight, whatever its subject.
  busy(): boolean;
  // Run the pass unless this subject already has one. The refusal is silent: the
  // work is already being done by whoever got there first.
  run(subject: string, pass: () => Promise<void>): Promise<void>;
}

export function createDistillGate(): DistillGate {
  const inFlight = new Set<string>();
  return {
    busy: () => inFlight.size > 0,
    async run(subject, pass) {
      if (inFlight.has(subject)) return;
      inFlight.add(subject);
      try {
        await pass();
      } finally {
        inFlight.delete(subject);
      }
    },
  };
}

export interface SweepDeps {
  // Shared with the distillation entry points, which is the point: a hangup's
  // pass and the sweep have to be able to see each other.
  gate: DistillGate;
  // What every topic still owes, read off disk. Threads whose reply is still
  // being written are left out — a pass over half a sentence is a pass over the
  // wrong transcript.
  collectArrears(isThreadBusy: (threadId: string) => boolean): Promise<TopicArrears[]>;
  // Run the one job the sweep picked. Never throws; returning false marks a
  // failed pass so the sweep backs off before retrying the same subject.
  distill(job: DistillJob, trigger: DistillTrigger): Promise<boolean | void>;
  now(): number;
  // Bind the recurring ticks — the timer and the return to the foreground — and
  // return the undo. The startup tick is not one of these; it has already
  // happened by the time this is called.
  schedule(tick: (trigger: DistillTrigger) => void): () => void;
  warn(message: string, error: unknown): void;
}

export interface Sweeps {
  // Look once, and pay at most one debt. Called on a timer, at startup, when the
  // app comes back to the front, and when a book is closed or swapped — every one
  // of them only a look, so a reader who has done nothing since the last pass
  // costs nothing but a few file reads.
  sweepDistillation(trigger: DistillTrigger): Promise<void>;
  // Bind the sweep for the life of the app: once now, and on every scheduled
  // tick after that. Returns the undo.
  start(isThreadBusy: (threadId: string) => boolean): () => void;
}

export function createSweeps(deps: SweepDeps): Sweeps {
  // Threads with a reply still being written. Set by the shell, which is the only
  // place that knows.
  let threadBusy: (threadId: string) => boolean = () => false;
  let sweeping = false;
  // Per-subject failure backoff so a broken pass does not spin every sweep tick.
  const failures = new Map<string, { count: number; retryAt: number }>();

  function recordFailure(key: string): void {
    const count = (failures.get(key)?.count ?? 0) + 1;
    const delay = Math.min(SWEEP_BACKOFF_MAX_MS, SWEEP_BACKOFF_BASE_MS * 2 ** (count - 1));
    failures.set(key, { count, retryAt: deps.now() + delay });
  }

  function eligibleArrears(topics: TopicArrears[], now: number): TopicArrears[] {
    if (failures.size === 0) return topics;
    const out: TopicArrears[] = [];
    for (const topic of topics) {
      const units = topic.units.filter((u) => (failures.get(sweepSubjectKey(u.unit))?.retryAt ?? 0) <= now);
      if (units.length > 0) out.push({ ...topic, units });
    }
    return out;
  }

  async function sweepDistillation(trigger: DistillTrigger): Promise<void> {
    // A pass already running is this tick's one pass, whoever started it. Two at
    // once on the same topic would each write back the meta they read before the
    // other one wrote, and one of the two cursors would be lost.
    if (sweeping || deps.gate.busy()) return;
    sweeping = true;
    try {
      const arrears = await deps.collectArrears(threadBusy);
      const job = selectDistillJob(eligibleArrears(arrears, deps.now()), deps.now());
      if (!job) return;
      const key = sweepSubjectKey(job.unit);
      try {
        const outcome = await deps.distill(job, trigger);
        if (outcome === false) recordFailure(key);
        else failures.delete(key);
      } catch (e) {
        recordFailure(key);
        deps.warn("observation sweep failed", e);
      }
    } catch (e) {
      // Reading the arrears is file I/O over data the reader owns; a sweep that
      // cannot read them says so once and waits for the next one.
      deps.warn("observation sweep failed", e);
    } finally {
      sweeping = false;
    }
  }

  function start(isThreadBusy: (threadId: string) => boolean): () => void {
    threadBusy = isThreadBusy;
    const tick = (trigger: DistillTrigger): void => {
      void sweepDistillation(trigger);
    };
    tick("startup");
    const unschedule = deps.schedule(tick);
    return () => {
      unschedule();
      threadBusy = () => false;
    };
  }

  return { sweepDistillation, start };
}
