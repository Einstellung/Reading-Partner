// Trackpad and mouse-wheel page turning in paged mode (wheel-turn.ts).
// Pure state machine + DOM wiring tests; run with `bun test`.

import { expect, test } from "bun:test";
import {
  attachWheelTurn,
  foldWheelTurn,
  IDLE_WHEEL_TURN,
  WHEEL_TURN_COOLDOWN_MS,
  WHEEL_TURN_IDLE_MS,
  WHEEL_TURN_MOMENTUM_GAP_MS,
  wheelTurnDelta,
  type WheelTurnHost,
  type WheelTurnState,
} from "./wheel-turn";

test("picks the dominant axis (vertical or horizontal)", () => {
  expect(wheelTurnDelta(2, 30, 0)).toBe(30);
  expect(wheelTurnDelta(-40, 5, 0)).toBe(-40);
  expect(wheelTurnDelta(0, 3, 1)).toBeGreaterThan(40);
  expect(wheelTurnDelta(0, 0, 0)).toBe(0);
});

test("one trackpad flick with long decaying momentum turns exactly one page", () => {
  const deltas = [10, 22, 30, 26, 20, 15, 11, 8, 6, 4, 3, 2, 1, 1];
  let state: WheelTurnState = IDLE_WHEEL_TURN;
  const turns: string[] = [];
  let t = 1000;
  for (const dy of deltas) {
    const r = foldWheelTurn(state, { deltaX: 0, deltaY: dy, deltaMode: 0, time: t });
    state = r.state;
    if (r.turn !== "none") turns.push(r.turn);
    t += 16;
  }
  expect(turns).toEqual(["next"]);
});

test("horizontal trackpad flick turns pages the same way", () => {
  const deltas = [-15, -20, -25, -18, -10, -5];
  let state: WheelTurnState = IDLE_WHEEL_TURN;
  const turns: string[] = [];
  let t = 1000;
  for (const dx of deltas) {
    const r = foldWheelTurn(state, { deltaX: dx, deltaY: 2, deltaMode: 0, time: t });
    state = r.state;
    if (r.turn !== "none") turns.push(r.turn);
    t += 16;
  }
  expect(turns).toEqual(["prev"]);
});

test("discrete mouse wheel clicks turn one page per notch", () => {
  let state: WheelTurnState = IDLE_WHEEL_TURN;
  const one = foldWheelTurn(state, { deltaX: 0, deltaY: 100, deltaMode: 0, time: 1000 });
  expect(one.turn).toBe("next");
  state = one.state;

  const two = foldWheelTurn(state, {
    deltaX: 0,
    deltaY: 100,
    deltaMode: 0,
    time: 1000 + WHEEL_TURN_MOMENTUM_GAP_MS + 30,
  });
  expect(two.turn).toBe("next");
});

test("reversing direction breaks momentum lock immediately", () => {
  let state: WheelTurnState = IDLE_WHEEL_TURN;
  const fwd = foldWheelTurn(state, { deltaX: 0, deltaY: 60, deltaMode: 0, time: 1000 });
  expect(fwd.turn).toBe("next");
  state = fwd.state;

  const back = foldWheelTurn(state, { deltaX: 0, deltaY: -60, deltaMode: 0, time: 1050 });
  expect(back.turn).toBe("prev");
});

test("a fresh rising flick after cooldown turns again without waiting for momentum to stop", () => {
  let state: WheelTurnState = IDLE_WHEEL_TURN;
  let t = 1000;
  const first = foldWheelTurn(state, { deltaX: 0, deltaY: 60, deltaMode: 0, time: t });
  expect(first.turn).toBe("next");
  state = first.state;

  // Decaying tail over the cooldown window.
  for (let i = 0; i < 25; i++) {
    t += 16;
    const tail = foldWheelTurn(state, { deltaX: 0, deltaY: 3, deltaMode: 0, time: t });
    expect(tail.turn).toBe("none");
    state = tail.state;
  }
  expect(t - 1000).toBeGreaterThanOrEqual(WHEEL_TURN_COOLDOWN_MS);

  // User starts a strong second flick in the same direction.
  t += 16;
  const spike1 = foldWheelTurn(state, { deltaX: 0, deltaY: 30, deltaMode: 0, time: t });
  state = spike1.state;
  t += 16;
  const spike2 = foldWheelTurn(state, { deltaX: 0, deltaY: 25, deltaMode: 0, time: t });
  expect(spike2.turn).toBe("next");
});

test("small idle deltas expire without triggering a turn", () => {
  const one = foldWheelTurn(IDLE_WHEEL_TURN, { deltaX: 0, deltaY: 25, deltaMode: 0, time: 1000 });
  expect(one.turn).toBe("none");
  const two = foldWheelTurn(one.state, {
    deltaX: 0,
    deltaY: 25,
    deltaMode: 0,
    time: 1000 + WHEEL_TURN_IDLE_MS + 10,
  });
  expect(two.turn).toBe("none");
});

function fakeContainer() {
  let handler: ((e: unknown) => void) | null = null;
  return {
    listeners: () => (handler ? 1 : 0),
    addEventListener(_type: string, h: (e: unknown) => void) {
      handler = h;
    },
    removeEventListener() {
      handler = null;
    },
    send(e: unknown) {
      handler?.(e);
    },
  } as unknown as HTMLElement & { listeners(): number; send(e: unknown): void };
}

function wheel(deltaY: number, opts: { deltaX?: number; ctrl?: boolean; meta?: boolean } = {}) {
  return {
    deltaX: opts.deltaX ?? 0,
    deltaY,
    deltaMode: 0,
    ctrlKey: !!opts.ctrl,
    metaKey: !!opts.meta,
    altKey: false,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  };
}

test("wiring is inert in vertical mode, when zoomed in, and on ctrl/meta zoom", () => {
  const container = fakeContainer();
  let paged = false;
  let zoomedIn = false;
  const turns: string[] = [];
  let now = 1000;
  const host: WheelTurnHost = { now: () => now };

  const detach = attachWheelTurn(
    container,
    {
      isPaged: () => paged,
      isZoomedIn: () => zoomedIn,
      turn: (d) => turns.push(d),
    },
    host,
  );

  // Vertical mode: untouched.
  const e1 = wheel(100);
  container.send(e1);
  expect(e1.prevented).toBe(false);
  expect(turns).toEqual([]);

  // Paged mode, zoomed in: untouched (pans magnified page).
  paged = true;
  zoomedIn = true;
  const e2 = wheel(100);
  container.send(e2);
  expect(e2.prevented).toBe(false);
  expect(turns).toEqual([]);

  // Paged mode, ctrl+wheel zoom: untouched (attachWheelZoom owns it).
  zoomedIn = false;
  const e3 = wheel(-100, { ctrl: true });
  container.send(e3);
  expect(e3.prevented).toBe(false);
  expect(turns).toEqual([]);

  // Paged mode at fit-page: prevented and turns page.
  now = 2000;
  const e4 = wheel(100);
  container.send(e4);
  expect(e4.prevented).toBe(true);
  expect(turns).toEqual(["next"]);

  detach();
  expect(container.listeners()).toBe(0);
});
