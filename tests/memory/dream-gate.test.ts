// The gate in front of a dream (src/memory/dream/gate.ts): one run at a time,
// and attempts at least DREAM_MIN_GAP_MS apart per process. Run: bun test.

import { expect, test } from "bun:test";
import { createDreamGate } from "../../src/memory/dream/gate";
import { DREAM_MIN_GAP_MS } from "../../src/memory/dream/schedule";

const NOW = 1_800_000_000_000;

// One run through the gate, the way live.ts does it: enter, work, leave.
async function attempt(
  gate: ReturnType<typeof createDreamGate>,
  now: number,
  body: () => Promise<void>,
  finished = true,
): Promise<boolean> {
  if (!gate.enter(now)) return false;
  try {
    await body();
    return true;
  } finally {
    gate.leave(now, finished);
  }
}

test("two calls at once run the dream once", async () => {
  const gate = createDreamGate();
  let runs = 0;
  const slow = async () => {
    runs += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
  };

  const [first, second] = await Promise.all([
    attempt(gate, NOW, slow),
    attempt(gate, NOW, slow),
  ]);

  expect(runs).toBe(1);
  expect(first).toBe(true);
  // Turned away, not queued: a queued second run is the four runs of 0.12.
  expect(second).toBe(false);
});

test("a second attempt inside the gap does not run", async () => {
  const gate = createDreamGate();
  let runs = 0;
  const body = async () => {
    runs += 1;
  };

  expect(await attempt(gate, NOW, body)).toBe(true);
  expect(await attempt(gate, NOW + DREAM_MIN_GAP_MS - 1, body)).toBe(false);
  expect(runs).toBe(1);
  expect(await attempt(gate, NOW + DREAM_MIN_GAP_MS, body)).toBe(true);
  expect(runs).toBe(2);
});

test("the gap holds even when the run failed", async () => {
  const gate = createDreamGate();
  let runs = 0;
  const body = async () => {
    runs += 1;
    throw new Error("the provider is down");
  };

  await expect(attempt(gate, NOW, body)).rejects.toThrow();
  expect(await attempt(gate, NOW + 60_000, async () => void (runs += 1))).toBe(false);
  expect(runs).toBe(1);
});

test("a check that found nothing owed leaves the gap open", async () => {
  const gate = createDreamGate();
  let runs = 0;
  const body = async () => {
    runs += 1;
  };

  // What live.ts does when fewer than five observations are unread: it enters,
  // reads, and leaves without an attempt, so the next check is let through.
  expect(await attempt(gate, NOW, body, false)).toBe(true);
  expect(await attempt(gate, NOW + 1, body)).toBe(true);
  expect(runs).toBe(2);
});
