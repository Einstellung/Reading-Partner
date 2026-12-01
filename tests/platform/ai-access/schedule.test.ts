// When the AI switch is read (src/platform/ai-access/schedule.ts).

import { expect, test } from "bun:test";
import { AI_ACCESS_FOREGROUND_GAP_MS, createAiAccessSchedule } from "../../../src/platform/ai-access/schedule";

function harness() {
  let now = 0;
  let checks = 0;
  let foreground: (() => void) | null = null;
  let signIn: (() => void) | null = null;
  let release: (() => void) | null = null;
  let hold = false;
  const schedule = createAiAccessSchedule({
    check: () => {
      checks++;
      if (!hold) return Promise.resolve();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    now: () => now,
    observeForeground: (cb) => {
      foreground = cb;
      return () => (foreground = null);
    },
    observeSignIn: (cb) => {
      signIn = cb;
      return () => (signIn = null);
    },
  });
  return {
    schedule,
    checks: () => checks,
    advance: (ms: number) => (now += ms),
    foreground: () => foreground?.(),
    signIn: () => signIn?.(),
    hold: (v: boolean) => (hold = v),
    release: () => release?.(),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("checks on start, and on the foreground only when five minutes have passed", async () => {
  const h = harness();
  h.schedule.start();
  await tick();
  expect(h.checks()).toBe(1);
  h.advance(AI_ACCESS_FOREGROUND_GAP_MS - 1);
  h.foreground();
  await tick();
  expect(h.checks()).toBe(1);
  h.advance(1);
  h.foreground();
  await tick();
  expect(h.checks()).toBe(2);
});

test("a sign-in change always checks", async () => {
  const h = harness();
  h.schedule.start();
  await tick();
  h.signIn();
  await tick();
  expect(h.checks()).toBe(2);
});

test("one look at a time; a sign-in change during one gets a look after it", async () => {
  const h = harness();
  h.hold(true);
  h.schedule.start();
  h.advance(AI_ACCESS_FOREGROUND_GAP_MS);
  h.foreground();
  expect(h.checks()).toBe(1);
  h.signIn();
  expect(h.checks()).toBe(1);
  h.hold(false);
  h.release();
  await tick();
  await tick();
  expect(h.checks()).toBe(2);
});

test("stopping unbinds both observers", async () => {
  const h = harness();
  const stop = h.schedule.start();
  await tick();
  stop();
  h.advance(AI_ACCESS_FOREGROUND_GAP_MS);
  h.foreground();
  h.signIn();
  await tick();
  expect(h.checks()).toBe(1);
});
