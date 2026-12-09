import { expect, test } from "bun:test";

import {
  CLOSE_MS,
  COVER_IN_SHARE,
  CONTENT_OUT_SHARE,
  OPEN_MS,
  REDUCED_MS,
  REVEAL_MS,
  SCRIM_SHARE,
  createRevealGate,
  whenStable,
  type FrameClock,
} from "../../../../../src/ui/components/reader/book-flight/plan";

function frames() {
  let now = 0;
  let queue: (() => void)[] = [];
  const clock: FrameClock = {
    frame: (cb) => {
      queue.push(cb);
      return cb;
    },
    cancelFrame: (h) => {
      queue = queue.filter((f) => f !== h);
    },
    now: () => now,
  };
  const step = (ms = 16) => {
    now += ms;
    const run = queue;
    queue = [];
    for (const f of run) f();
  };
  return { clock, step, pending: () => queue.length };
}

const box = (left: number, width = 100) => ({ left, top: 0, width, height: 100 });

test("the page's box counts once it reads the same on two frames running", () => {
  const { clock, step } = frames();
  const reads = [null, box(0), box(10), box(10), box(99)];
  let i = 0;
  let got: unknown = "none";
  whenStable(() => reads[i++] ?? null, (b) => (got = b), { clock });
  step(); // null
  step(); // 0
  step(); // 10
  expect(got).toBe("none");
  step(); // 10 again
  expect(got).toEqual(box(10));
});

test("a box with no size is not a page yet", () => {
  const { clock, step } = frames();
  let got: unknown = "none";
  whenStable(() => box(0, 0), (b) => (got = b), { clock, timeoutMs: 1000 });
  for (let k = 0; k < 10; k++) step();
  expect(got).toBe("none");
});

test("a box that keeps moving is taken as it last stood when the wait runs out", () => {
  const { clock, step, pending } = frames();
  let x = 0;
  let got: unknown = "none";
  whenStable(() => box(x++), (b) => (got = b), { clock, timeoutMs: 100 });
  for (let k = 0; k < 10; k++) step(16);
  expect(got).toEqual(box(6));
  expect(pending()).toBe(0);
});

test("a cancelled wait never answers", () => {
  const { clock, step } = frames();
  let got: unknown = "none";
  const cancel = whenStable(() => box(0), (b) => (got = b), { clock });
  step();
  cancel();
  step();
  step();
  expect(got).toBe("none");
});

function timers() {
  let now = 0;
  let list: { at: number; cb: () => void }[] = [];
  return {
    later: (cb: () => void, ms: number) => {
      const t = { at: now + ms, cb };
      list.push(t);
      return t;
    },
    cancelLater: (h: unknown) => {
      list = list.filter((t) => t !== h);
    },
    advance(ms: number) {
      now += ms;
      const due = list.filter((t) => t.at <= now);
      list = list.filter((t) => t.at > now);
      for (const t of due) t.cb();
    },
  };
}

test("the cover lifts once it has landed and the page is painted, in either order", () => {
  for (const order of [["landed", "painted"], ["painted", "landed"]] as const) {
    const t = timers();
    const why: string[] = [];
    const gate = createRevealGate((w) => why.push(w), { ...t, capMs: 2000 });
    gate[order[0]]();
    expect(why).toEqual([]);
    gate[order[1]]();
    expect(why).toEqual(["painted"]);
    expect(gate.done()).toBe(true);
    t.advance(5000);
    gate.painted();
    expect(why).toEqual(["painted"]);
  }
});

test("a page still not painted is shown as it is once the cover has held long enough", () => {
  const t = timers();
  const why: string[] = [];
  const gate = createRevealGate((w) => why.push(w), { ...t, capMs: 2000 });
  // Painted or not, nothing lifts before the cover has landed.
  t.advance(10_000);
  expect(why).toEqual([]);
  gate.landed();
  t.advance(1999);
  expect(why).toEqual([]);
  t.advance(1);
  expect(why).toEqual(["cap"]);
  gate.painted();
  expect(why).toEqual(["cap"]);
});

test("a cancelled gate never lifts", () => {
  const t = timers();
  const why: string[] = [];
  const gate = createRevealGate((w) => why.push(w), { ...t });
  gate.landed();
  gate.cancel();
  gate.painted();
  t.advance(5000);
  expect(why).toEqual([]);
});

test("the timings stay inside the motion budget", () => {
  // Container transform: about half a second in, a little less out.
  expect(OPEN_MS).toBeGreaterThanOrEqual(420);
  expect(OPEN_MS).toBeLessThanOrEqual(500);
  expect(CLOSE_MS).toBeGreaterThanOrEqual(350);
  expect(CLOSE_MS).toBeLessThanOrEqual(400);
  expect(REVEAL_MS).toBeGreaterThanOrEqual(150);
  expect(REVEAL_MS).toBeLessThanOrEqual(200);
  expect(SCRIM_SHARE).toBeLessThanOrEqual(0.4);
  expect(CONTENT_OUT_SHARE).toBeLessThanOrEqual(0.25);
  expect(COVER_IN_SHARE).toBeLessThanOrEqual(0.3);
  expect(REDUCED_MS).toBe(150);
});
