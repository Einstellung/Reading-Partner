// One look at the clock: what is due on this device, and the bell it rings.
//
// The only side effects in this directory. Everything it decides comes from
// schedule.ts, which is pure; what is here is the order — ring, then write down
// — and it is that way round because ringing twice for one anchor leaves one
// bell (the bell's id is the schedule and the anchor) while a bell that was
// never rung because the record went first is an hour silently skipped.

import { observeAppLifecycle, type LifecycleTarget } from "../../platform/app/lifecycle";
import { appBells, type BellStore } from "../bell";
import { appFired, type FiredStore } from "./fired";
import { dueJobs, registeredUpkeepJobs, type UpkeepJob } from "./jobs";
import { dueSchedules, registeredSchedules, type DueSchedule, type Schedule } from "./schedule";

export interface ScheduleTickDeps {
  now?: number;
  /** Defaults to everything registered. */
  schedules?: readonly Schedule[];
  /**
   * Whether this device has heard from the others since it came up or came
   * back. The upkeep jobs wait for it: they would otherwise compete with the
   * reader's first question for the disk and the network. Defaults to true.
   */
  ready?: () => boolean;
  fired?: FiredStore;
  bells?: BellStore;
  /** Defaults to every upkeep job registered (jobs.ts). */
  jobs?: readonly UpkeepJob[];
  /** When each job last ran; defaults to this process's own. */
  jobRuns?: Map<string, number>;
}

/** A wake bell's id: one per schedule per anchor, so a second ring is the same bell. */
export function wakeBellId(scheduleId: string, anchor: number): string {
  return `wake-${scheduleId}-${anchor}`;
}

/**
 * Ring for whatever this device owes, and say what was dealt with. Never
 * rejects on a bell that would not write: an hour that could not be rung for is
 * late, and it must not take the tick down with it.
 */
export async function runScheduleTick(deps: ScheduleTickDeps): Promise<DueSchedule[]> {
  const now = deps.now ?? Date.now();
  const due = await ringSchedules(deps, now);
  await runUpkeepJobs(deps, now);
  return due;
}

/** How often the clock is asked. Nothing here is due more precisely than this. */
export const SCHEDULE_TICK_MS = 5 * 60_000;

export interface ScheduleClockDeps {
  intervalMs: number;
  /** Passed to every tick (ScheduleTickDeps.ready). */
  ready?: () => boolean;
  /** The app came back to the front: called before that edge's tick. */
  edge?: () => void;
  /** The window, for the foreground edge. */
  target: LifecycleTarget;
  /** The tick itself; a test hands its own. */
  tick?: (deps: ScheduleTickDeps) => Promise<unknown>;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

/**
 * Ask the clock now, every `intervalMs`, and whenever the app comes back to
 * the foreground. Every device and shell starts this (the shell's background
 * services), because the upkeep jobs are owed by every device for its own
 * disk. The interval is a hint: a suspended webview runs no timers, which is what the
 * foreground edge is for. Returns the stop.
 */
export function startScheduleClock(deps: ScheduleClockDeps): () => void {
  const tick = deps.tick ?? runScheduleTick;
  const run = (): void => {
    void tick({ ready: deps.ready }).catch((e) =>
      console.warn("the schedule check failed", e),
    );
  };
  const set = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
  const clear = deps.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  const handle = set(run, deps.intervalMs);
  const unobserve = observeAppLifecycle(deps.target, {
    onForeground: () => {
      deps.edge?.();
      run();
    },
    onBackground: () => {},
  });
  run();
  return () => {
    clear(handle);
    unobserve();
  };
}

async function ringSchedules(deps: ScheduleTickDeps, now: number): Promise<DueSchedule[]> {
  const schedules = deps.schedules ?? registeredSchedules();
  if (schedules.length === 0) return [];
  const fired = deps.fired ?? appFired();
  const due = dueSchedules(schedules, await fired.read(), now);
  const bells = deps.bells ?? appBells();
  for (const item of due) {
    if (item.action === "fire") {
      try {
        await bells.ring(
          "wake",
          { scheduleId: item.schedule.id, brief: item.schedule.brief },
          { id: wakeBellId(item.schedule.id, item.anchor), at: item.anchor },
        );
      } catch (e) {
        console.warn(`failed to ring for the schedule ${item.schedule.id}`, e);
        continue;
      }
    }
    await fired.record(item.schedule.id, item.anchor);
  }
  return due;
}

// When each upkeep job last ran in this process. Written down before the job
// runs: a job that failed is late by an interval rather than retried on every
// five-minute tick. Two ticks can overlap (a foreground edge lands while the
// timer's is running), so a job already running is skipped rather than started
// twice.
const jobRuns = new Map<string, number>();
const runningJobs = new Set<string>();

async function runUpkeepJobs(deps: ScheduleTickDeps, now: number): Promise<void> {
  // Nothing written down either: the job stays owed for the next tick.
  if (deps.ready && !deps.ready()) return;
  const runs = deps.jobRuns ?? jobRuns;
  const jobs = (deps.jobs ?? registeredUpkeepJobs()).filter((j) => !runningJobs.has(j.id));
  const due = dueJobs(jobs, runs, now);
  if (due.length === 0) return;
  for (const job of due) runningJobs.add(job.id);
  try {
    for (const job of due) {
      runs.set(job.id, now);
      try {
        await job.run();
      } catch (e) {
        console.warn(`the upkeep job ${job.id} failed`, e);
      }
    }
  } finally {
    for (const job of due) runningJobs.delete(job.id);
  }
}
