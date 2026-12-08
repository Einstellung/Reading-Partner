// The shell's motion arithmetic (base/flip.ts, docs/ui/1030): where a moved
// element starts, and how a copy of the page is carried to its new box.
import { expect, test } from "bun:test";

import { flipOffset, ghostMotion, moved, parseDuration, reducesMotion, whenSteady } from "../../../../src/ui/components/base/flip";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

test("a moved element starts where its old box was", () => {
  expect(flipOffset(box(0, 0, 100, 10), box(280, 0, 100, 10))).toEqual({ dx: -280, dy: 0 });
  // Centred on a column that narrowed from the left: half the distance.
  expect(flipOffset(box(0, 0, 1000, 10), box(200, 0, 800, 10), "center")).toEqual({ dx: -100, dy: 0 });
  expect(moved({ dx: 0.2, dy: -0.4 })).toBe(false);
  expect(moved({ dx: 0, dy: 1 })).toBe(true);
});

test("a page fitted to its width shrinks with its column and still reaches the bottom", () => {
  // The panel opens: the book goes from the whole 1440 to the 1160 beside it.
  const m = ghostMotion(box(0, 0, 1440, 900), box(280, 0, 1160, 900), true);
  expect(m.scale).toBeCloseTo(1160 / 1440);
  expect(m.dx).toBe(280);
  expect(m.dy).toBe(0);
  expect(m.width).toBe(1440);
  // Drawn taller by the inverse of the scale: 900 tall on arrival.
  expect(m.height * m.scale).toBeCloseTo(900);
});

test("a page that grows keeps the old height and overflows the bottom", () => {
  const m = ghostMotion(box(280, 0, 1160, 900), box(0, 0, 1440, 900), true);
  expect(m.scale).toBeCloseTo(1440 / 1160);
  expect(m.dx).toBe(-280);
  expect(m.height).toBe(900);
});

test("a page that keeps its size moves its centre to the new centre", () => {
  const m = ghostMotion(box(0, 0, 1440, 900), box(280, 0, 1160, 900), false);
  expect(m.scale).toBe(1);
  // Old centre 720, new centre 860.
  expect(m.dx).toBe(140);
});

test("duration tokens read in ms and s", () => {
  expect(parseDuration("520ms")).toBe(520);
  expect(parseDuration(" 0.25s ")).toBe(250);
  expect(parseDuration("fast")).toBeNull();
});

test("with no window to ask, nothing moves", () => {
  expect(reducesMotion(null)).toBe(true);
  const calm = { matchMedia: () => ({ matches: false }) } as unknown as Window;
  expect(reducesMotion(calm)).toBe(false);
});

// Frames at the given times; returns when `then` ran (or null).
function steadyAt(times: number[]): number | null {
  let i = 0;
  let ranAt: number | null = null;
  const win = {
    requestAnimationFrame: (cb: (t: number) => void) => {
      const t = times[i++];
      if (t !== undefined) cb(t);
      return 0;
    },
  } as unknown as Window;
  whenSteady(win, () => {
    ranAt = times[i - 1] ?? null;
  });
  return ranAt;
}

test("a held motion waits out the step's frames, then starts on a steady run", () => {
  const every = (gap: number, n: number) => Array.from({ length: n }, (_, k) => k * gap);
  // On time from the start: not before the floor.
  expect(steadyAt(every(8.3, 30))).toBeGreaterThanOrEqual(64);
  expect(steadyAt(every(8.3, 30))).toBeLessThan(80);
  // A long frame near the floor resets the run.
  expect(steadyAt([0, 8, 16, 24, 32, 40, 48, 90, 98, 106])).toBe(106);
  // Never steady: starts at the ceiling regardless.
  expect(steadyAt([0, 30, 50, 90, 110, 150, 170])).toBe(170);
});
