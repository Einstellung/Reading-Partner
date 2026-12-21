// Which line on a reopened thread went unanswered (reading/turn/unanswered.ts).

import { expect, test } from "bun:test";
import { TURN_STALL_MS } from "../../../src/legion/durable/stall";
import type { ThreadMessage } from "../../../src/platform/app/threads";
import { unansweredLine } from "../../../src/reading/turn/unanswered";

const NOW = 10_000_000;
const user = (ts: number, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ role: "user", text: `u${ts}`, ts, ...extra });
const ai = (ts: number, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ role: "ai", text: `a${ts}`, ts, ...extra });

test("the reader's newest line with nothing after it, once the stall window has passed", () => {
  const old = NOW - TURN_STALL_MS;
  expect(unansweredLine([user(1), ai(2), user(old)], NOW)?.ts).toBe(old);
  expect(unansweredLine([user(1), ai(2), user(old + 1)], NOW)).toBeUndefined();
  expect(unansweredLine([user(1), ai(2)], NOW)).toBeUndefined();
  expect(unansweredLine([], NOW)).toBeUndefined();
});

test("read by timestamp, spoken and time-inserted rows left out", () => {
  // Two lines said while the failed turn ran, filed after it: the newest is unanswered.
  expect(unansweredLine([user(1), ai(3), user(2), user(4)], NOW)?.ts).toBe(4);
  // A reply filed before the line it answers is still the newest row.
  expect(unansweredLine([ai(5), user(4)], NOW)).toBeUndefined();
  expect(unansweredLine([user(1), ai(2, { voice: true }), user(3, { insertByTime: true })], NOW)?.ts).toBe(1);
  expect(unansweredLine([user(1), ai(2), user(3, { voice: true })], NOW)).toBeUndefined();
});
