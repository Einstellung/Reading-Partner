// The reading view's page label timing (src/ui/components/reader/page-label-flash.ts).
// Run: bun test.

import { expect, test } from "bun:test";
import {
  createPageLabelFlash,
  type FlashTimers,
} from "../../../../src/ui/components/reader/page-label-flash";

function fakeClock() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: FlashTimers = {
    set: (fn, ms) => {
      const id = next++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clear: (h) => void pending.delete(h as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, p] of [...pending]) {
      if (p.at <= now) {
        pending.delete(id);
        p.fn();
      }
    }
  };
  return { timers, advance, pending };
}

test("a poke shows the label and it hides after the hold", () => {
  const clock = fakeClock();
  const seen: boolean[] = [];
  const flash = createPageLabelFlash((s) => seen.push(s), 1500, clock.timers);
  flash.poke();
  expect(seen).toEqual([true]);
  clock.advance(1499);
  expect(seen).toEqual([true]);
  clock.advance(1);
  expect(seen).toEqual([true, false]);
});

test("pokes while scrolling keep it up until 1.5 s after the last one", () => {
  const clock = fakeClock();
  const seen: boolean[] = [];
  const flash = createPageLabelFlash((s) => seen.push(s), 1500, clock.timers);
  flash.poke();
  for (let i = 0; i < 5; i++) {
    clock.advance(1000);
    flash.poke();
  }
  expect(seen).toEqual([true]);
  clock.advance(1500);
  expect(seen).toEqual([true, false]);
  flash.poke();
  expect(seen).toEqual([true, false, true]);
});

test("dispose drops the pending hide", () => {
  const clock = fakeClock();
  const seen: boolean[] = [];
  const flash = createPageLabelFlash((s) => seen.push(s), 1500, clock.timers);
  flash.poke();
  flash.dispose();
  expect(clock.pending.size).toBe(0);
  clock.advance(5000);
  expect(seen).toEqual([true]);
});
