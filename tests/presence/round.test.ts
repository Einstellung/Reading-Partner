import { describe, expect, test } from "bun:test";
import {
  createMemoryRound,
  ROUND_RETRY_MS,
  ROUND_TICK_MS,
  type MemoryRoundDeps,
} from "../../src/presence/round";
import { createFirstPassWatch } from "../../src/platform/sync/first-pass";

interface World {
  synced: boolean;
  foreground: boolean;
  turn: boolean;
}

function harness(world: World) {
  const calls = { dream: 0, sweep: 0, edge: 0, cancelled: 0 };
  const timers: { ms: number; cb: () => void }[] = [];
  let foreground: (() => void) | null = null;
  let exit: (() => void) | null = null;
  const deps: MemoryRoundDeps = {
    edge: () => {
      calls.edge += 1;
    },
    synced: () => world.synced,
    foreground: () => world.foreground,
    turnRunning: () => world.turn,
    dream: async () => {
      calls.dream += 1;
    },
    sweep: async () => {
      calls.sweep += 1;
    },
    setTimer: (ms, cb) => {
      timers.push({ ms, cb });
      return () => {
        calls.cancelled += 1;
      };
    },
    onForeground: (cb) => {
      foreground = cb;
    },
    onExit: (cb) => {
      exit = cb;
    },
  };
  return {
    round: createMemoryRound(deps),
    calls,
    timers,
    foreground: () => foreground!(),
    exit: () => exit!(),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const last = <T,>(xs: T[]): T => xs[xs.length - 1];

describe("the memory round", () => {
  test("the dream waits for the first sync pass and for the running turn to end", async () => {
    const world = { synced: false, foreground: true, turn: false };
    const h = harness(world);
    h.round.start();
    await settle();
    expect(h.calls.dream).toBe(0);
    // Held back, so the next look is the short one.
    expect(last(h.timers).ms).toBe(ROUND_RETRY_MS);

    world.synced = true;
    world.turn = true;
    last(h.timers).cb();
    await settle();
    expect(h.calls.dream).toBe(0);
    expect(last(h.timers).ms).toBe(ROUND_RETRY_MS);

    world.turn = false;
    last(h.timers).cb();
    await settle();
    expect(h.calls.dream).toBe(1);
    expect(last(h.timers).ms).toBe(ROUND_TICK_MS);
  });

  test("in the background the dream is not asked for, and nothing is held", async () => {
    const h = harness({ synced: true, foreground: false, turn: false });
    expect(await h.round.check()).toBe(false);
    expect(h.calls.dream).toBe(0);
    expect(h.calls.sweep).toBe(1);
  });

  test("every check in front asks the dream, which decides whether one is owed", async () => {
    const h = harness({ synced: true, foreground: true, turn: false });
    await h.round.check();
    await h.round.check();
    expect(h.calls.dream).toBe(2);
  });

  test("the conflict sweep runs on every check, synced or not", async () => {
    const h = harness({ synced: false, foreground: true, turn: true });
    expect(await h.round.check()).toBe(true);
    expect(h.calls.sweep).toBe(1);
  });

  test("a return to the front marks the sync edge before it checks", async () => {
    const h = harness({ synced: true, foreground: true, turn: false });
    h.round.start();
    await settle();
    h.foreground();
    expect(h.calls.edge).toBe(1);
    await settle();
    expect(h.calls.sweep).toBe(2);
    expect(h.calls.dream).toBe(2);
  });

  test("start is idempotent and exit cancels the pending tick", async () => {
    const h = harness({ synced: true, foreground: true, turn: false });
    h.round.start();
    h.round.start();
    await settle();
    expect(h.calls.sweep).toBe(1);
    h.exit();
    expect(h.calls.cancelled).toBe(1);
  });
});

// Most readers never sign in to sync. initSync still sets graceSince and
// announces a status with no engine (platform/sync/index.ts), and the
// first-pass watch reads that as nothing to wait for — on the way up and on
// every return to the front — so the dream is held only by a running turn.
describe("a device that does not sync", () => {
  test("asks for the dream once initSync has run and no turn is running", async () => {
    const clock = 1_800_000_000_000;
    const watch = createFirstPassWatch(() => clock);
    let turn = false;
    let dreams = 0;
    const timers: (() => void)[] = [];
    let foreground: (() => void) | null = null;
    const round = createMemoryRound({
      edge: () => watch.edge(),
      synced: () => watch.settled(),
      foreground: () => true,
      turnRunning: () => turn,
      dream: async () => {
        dreams += 1;
      },
      sweep: async () => {},
      setTimer: (_ms, cb) => {
        timers.push(cb);
        return () => {};
      },
      onForeground: (cb) => {
        foreground = cb;
      },
      onExit: () => {},
    });

    // The round's first check can land before initSync has read its state.
    watch.status({ graceSince: null, engineStarted: false, running: false, lastSyncAt: null });
    round.start();
    await settle();
    expect(dreams).toBe(0);

    // initSync, signed out: no engine, nothing to wait for. A turn is running.
    watch.status({ graceSince: clock, engineStarted: false, running: false, lastSyncAt: null });
    expect(watch.settled()).toBe(true);
    turn = true;
    last(timers)();
    await settle();
    expect(dreams).toBe(0);

    turn = false;
    last(timers)();
    await settle();
    expect(dreams).toBe(1);

    // After a return to the front: the edge does not hold it.
    foreground!();
    await settle();
    expect(dreams).toBe(2);
  });
});
