// When a dream is owed, and what every device's record says was read
// (src/memory/dream/schedule.ts, runs.ts). Run: bun test.

import { expect, test } from "bun:test";
import {
  DREAM_MAX_FAILURES_PER_DAY,
  DREAM_MIN_GAP_MS,
  DREAM_MIN_NEW,
  EMPTY_DREAM_STATE,
  afterAttempt,
  countUnread,
  dreamFailureCapReached,
  dreamFailuresToday,
  dreamGapElapsed,
  isDreamOwed,
} from "../../src/memory/dream/schedule";
import type { DreamState } from "../../src/memory/dream/schedule";
import { parseDreamRun, readByAnyDevice } from "../../src/memory/dream/runs";

const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `obs-${from + i}`);

test("a device that has never run owes a dream once five candidates are there", () => {
  expect(DREAM_MIN_NEW).toBe(5);
  expect(isDreamOwed(ids(4), new Set())).toBe(false);
  expect(isDreamOwed(ids(5), new Set())).toBe(true);
});

test("only candidates no dream has read count toward the threshold", () => {
  // Thirty left uncited by the last dream, four new since.
  const read = new Set(ids(30));
  expect(countUnread(ids(34), read)).toBe(4);
  expect(isDreamOwed(ids(34), read)).toBe(false);
  expect(isDreamOwed(ids(35), read)).toBe(true);
});

test("what another device's dream read is read here too", () => {
  const records = [
    { deviceId: "ipad", lastRunAt: 1, read: ids(20) },
    { deviceId: "phone", lastRunAt: 2, read: ids(3, 20) },
  ];
  const read = readByAnyDevice(records);
  // The phone picked up after the iPad: nothing new, so nothing owed.
  expect(isDreamOwed(ids(23), read)).toBe(false);
  expect(countUnread(ids(28), read)).toBe(5);
});

test("two attempts on one device are at least ten minutes apart", () => {
  expect(DREAM_MIN_GAP_MS).toBe(10 * 60_000);
  const now = 1_800_000_000_000;
  expect(dreamGapElapsed(null, now)).toBe(true);
  expect(dreamGapElapsed(now - DREAM_MIN_GAP_MS + 1, now)).toBe(false);
  expect(dreamGapElapsed(now - DREAM_MIN_GAP_MS, now)).toBe(true);
});

test("a record file that is not one reads as nothing, and an old one as having read nothing", () => {
  expect(parseDreamRun('{"deviceId":"d","lastRunAt":5,"read":["a",3,"b"]}')).toEqual({
    deviceId: "d",
    lastRunAt: 5,
    read: ["a", "b"],
  });
  expect(parseDreamRun('{"deviceId":"d","lastRunAt":5}')).toEqual({ deviceId: "d", lastRunAt: 5, read: [] });
  expect(parseDreamRun('{"deviceId":"d"}')).toBeNull();
  expect(parseDreamRun("not json")).toBeNull();
});

const failure = { name: "Error", message: "boom" };
const stateWith = (patch: Partial<DreamState>): DreamState => ({ ...EMPTY_DREAM_STATE, ...patch });

test("three failures on one local day close the day; the next day opens it again", () => {
  expect(DREAM_MAX_FAILURES_PER_DAY).toBe(3);
  let state = EMPTY_DREAM_STATE;
  for (let i = 1; i <= 3; i++) {
    expect(dreamFailureCapReached(state, "2026-11-29")).toBe(false);
    state = { ...state, ...afterAttempt(state, "failed", failure, "2026-11-29") };
    expect(dreamFailuresToday(state, "2026-11-29")).toBe(i);
  }
  expect(dreamFailureCapReached(state, "2026-11-29")).toBe(true);
  expect(dreamFailureCapReached(state, "2026-11-30")).toBe(false);
  expect(dreamFailuresToday(state, "2026-11-30")).toBe(0);
});

test("a failure on a new day starts the count at one", () => {
  const state = stateWith({ failureDay: "2026-11-28", failuresToday: 2 });
  const next = afterAttempt(state, "failed", failure, "2026-11-29");
  expect(next).toEqual({ lastError: failure, failureDay: "2026-11-29", failuresToday: 1 });
});

test("a merged or no-change attempt clears the count and the error", () => {
  const state = stateWith({ failureDay: "2026-11-29", failuresToday: 2, lastError: failure });
  for (const outcome of ["merged", "no-change"] as const) {
    expect(afterAttempt(state, outcome, null, "2026-11-29")).toEqual({
      lastError: null,
      failureDay: null,
      failuresToday: 0,
    });
  }
});

test("a state with no failure fields reads as no failures", () => {
  expect(dreamFailuresToday(EMPTY_DREAM_STATE, "2026-11-29")).toBe(0);
  expect(dreamFailureCapReached(EMPTY_DREAM_STATE, "2026-11-29")).toBe(false);
});
