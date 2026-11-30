import { expect, test } from "bun:test";
import {
  UPKEEP_INTERVAL_MS,
  dueJobs,
  runScheduleTick,
  startScheduleClock,
  type UpkeepJob,
} from "../../../src/legion/schedule";

function job(runs: number[], id = "sweep"): UpkeepJob {
  return {
    id,
    run: async () => {
      runs.push(1);
    },
  };
}

const NOW = new Date(2026, 8, 27, 10, 0).getTime();

test("a job is due once in a new process, then once per interval", () => {
  const j = job([]);
  expect(dueJobs([j], new Map(), NOW)).toEqual([j]);
  expect(dueJobs([j], new Map([["sweep", NOW]]), NOW + UPKEEP_INTERVAL_MS - 1)).toEqual([]);
  expect(dueJobs([j], new Map([["sweep", NOW]]), NOW + UPKEEP_INTERVAL_MS)).toEqual([j]);
});

test("the tick runs a job after start-up and again an interval later, not on every tick", async () => {
  const runs: number[] = [];
  const jobRuns = new Map<string, number>();
  const tick = (now: number) => runScheduleTick({ now, schedules: [], jobs: [job(runs)], jobRuns });

  await tick(NOW);
  expect(runs).toHaveLength(1);
  await tick(NOW + 5 * 60_000);
  expect(runs).toHaveLength(1);
  await tick(NOW + UPKEEP_INTERVAL_MS);
  expect(runs).toHaveLength(2);
});

test("the upkeep jobs wait for the first sync pass, and stay owed until it lands", async () => {
  const runs: number[] = [];
  const jobRuns = new Map<string, number>();
  let ready = false;
  const tick = () =>
    runScheduleTick({ now: NOW, schedules: [], jobs: [job(runs)], jobRuns, ready: () => ready });
  await tick();
  expect(runs).toHaveLength(0);
  ready = true;
  await tick();
  expect(runs).toHaveLength(1);
});

test("a job that throws is late by an interval, not retried on the next tick", async () => {
  let calls = 0;
  const failing: UpkeepJob = {
    id: "boom",
    run: async () => {
      calls += 1;
      throw new Error("disk");
    },
  };
  const jobRuns = new Map<string, number>();
  await runScheduleTick({ now: NOW, schedules: [], jobs: [failing], jobRuns });
  await runScheduleTick({ now: NOW + 60_000, schedules: [], jobs: [failing], jobRuns });
  expect(calls).toBe(1);
});

test("the schedule clock asks at start, on every interval and on the way back to the foreground", async () => {
  const listeners = new Map<string, () => void>();
  const target = {
    document: { hidden: false },
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const asked: string[] = [];
  let interval: (() => void) | null = null;
  let cleared = false;
  let edges = 0;
  const stop = startScheduleClock({
    intervalMs: 1_000,
    target,
    edge: () => {
      edges += 1;
    },
    tick: async () => {
      asked.push(`edges=${edges}`);
    },
    setInterval: (fn) => {
      interval = fn;
      return 1;
    },
    clearInterval: () => {
      cleared = true;
    },
  });
  expect(asked).toEqual(["edges=0"]);
  (interval as unknown as () => void)();
  expect(asked).toEqual(["edges=0", "edges=0"]);
  listeners.get("blur")?.();
  listeners.get("focus")?.();
  // The sync edge is marked before the foreground tick asks.
  expect(asked).toEqual(["edges=0", "edges=0", "edges=1"]);
  stop();
  expect(cleared).toBe(true);
  expect(listeners.size).toBe(0);
});
