import { expect, test } from "bun:test";

import {
  FIRST_SCREEN_ATTRIBUTE,
  type FirstScreenProbe,
  type RevealClock,
  claimFirstScreen,
  firstScreenPainted,
  holdUntilFirstScreen,
  imagesOnScreen,
} from "../../../../src/ui/components/reader/first-screen";

// A stand-in DOM: just enough tree, boxes and image state for the probe. The
// screen is 0..800 x 0..600.
interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface FakeSpec {
  tag?: string;
  box?: Box;
  attrs?: Record<string, string>;
  hidden?: boolean;
  complete?: boolean;
  naturalWidth?: number;
  children?: FakeEl[];
  shadow?: FakeEl[];
}
interface FakeEl {
  tagName: string;
  box: Box;
  hidden: boolean;
  complete: boolean;
  naturalWidth: number;
  attrs: Map<string, string>;
  children: FakeEl[];
  shadowRoot: { querySelectorAll(sel: string): FakeEl[]; childElementCount: number } | null;
  ownerDocument: { fonts: { status: string } };
  querySelectorAll(sel: string): FakeEl[];
  setAttribute(n: string, v: string): void;
  removeAttribute(n: string): void;
  getAttribute(n: string): string | null;
}

const SCREEN: Box = { top: 0, bottom: 600, left: 0, right: 800 };
const OFF: Box = { top: 2000, bottom: 2600, left: 0, right: 800 };
const fonts = { status: "loaded" };

function all(nodes: FakeEl[]): FakeEl[] {
  return nodes.flatMap((n) => [n, ...all(n.children)]);
}

function match(el: FakeEl, sel: string): boolean {
  if (sel === "*") return true;
  if (sel === "img") return el.tagName === "IMG";
  const attr = /^\[([\w-]+)\]$/.exec(sel);
  return attr ? el.attrs.has(attr[1]) : false;
}

function el(spec: FakeSpec = {}): FakeEl {
  const children = spec.children ?? [];
  const shadow = spec.shadow;
  const node: FakeEl = {
    tagName: (spec.tag ?? "div").toUpperCase(),
    box: spec.box ?? SCREEN,
    hidden: spec.hidden ?? false,
    complete: spec.complete ?? true,
    naturalWidth: spec.naturalWidth ?? 0,
    attrs: new Map(Object.entries(spec.attrs ?? {})),
    children,
    shadowRoot: shadow
      ? { querySelectorAll: (sel) => all(shadow).filter((n) => match(n, sel)), childElementCount: shadow.length }
      : null,
    ownerDocument: { fonts },
    querySelectorAll: (sel) => all(children).filter((n) => match(n, sel)),
    setAttribute: (n, v) => void node.attrs.set(n, v),
    removeAttribute: (n) => void node.attrs.delete(n),
    getAttribute: (n) => node.attrs.get(n) ?? null,
  };
  return node;
}

const probe: FirstScreenProbe = {
  rectOf: (e) => (e as unknown as FakeEl).box,
  hidden: (e) => (e as unknown as FakeEl).hidden,
};

const img = (spec: FakeSpec = {}) => el({ tag: "img", naturalWidth: 100, ...spec });
const raster = (children: FakeEl[], spec: FakeSpec = {}) =>
  el({ attrs: { "data-page-raster": "" }, children, ...spec });
const painted = (root: FakeEl, ready = true) => firstScreenPainted(root as unknown as Element, ready, probe);

test("nothing is painted before the engine says it is up", () => {
  expect(painted(el({ children: [raster([img()])] }), false)).toBe(false);
});

test("a page on screen without its raster is not painted yet", () => {
  // PDFium's handle is ready before any page has a picture.
  expect(painted(el({ children: [raster([])] }))).toBe(false);
  expect(painted(el({ children: [raster([img({ complete: false, naturalWidth: 0 })])] }))).toBe(false);
  expect(painted(el({ children: [raster([img()])] }))).toBe(true);
});

test("a page held hidden for placement is not painted yet", () => {
  expect(painted(el({ children: [raster([img()], { hidden: true })] }))).toBe(false);
});

test("pages off screen do not hold the first screen", () => {
  const root = el({ children: [raster([img()]), raster([], { box: OFF })] });
  expect(painted(root)).toBe(true);
});

test("a text page is painted once its images on screen are in, inside the cards too", () => {
  const loading = img({ complete: false });
  const card = el({ shadow: [el({ children: [loading] })] });
  const root = el({ children: [card] });
  expect(imagesOnScreen(root as unknown as Element, probe)).toHaveLength(1);
  expect(painted(root)).toBe(false);
  loading.complete = true;
  expect(painted(root)).toBe(true);
  // A card off screen is not looked into.
  const offCard = el({ box: OFF, shadow: [img({ complete: false })] });
  expect(painted(el({ children: [el({ shadow: [el()] }), offCard] }))).toBe(true);
});

test("a frame with no page on screen is not painted, whatever else is in it", () => {
  // The empty desk with a mark's highlight bar on it: no raster, no card.
  expect(painted(el({ children: [el({ children: [el()] })] }))).toBe(false);
  // A raster or a card that is off screen does not count.
  expect(painted(el({ children: [raster([img()], { box: OFF })] }))).toBe(false);
  expect(painted(el({ children: [el({ box: OFF, shadow: [el()] })] }))).toBe(false);
  // A card with nothing laid out in it yet does not count either.
  expect(painted(el({ children: [el({ shadow: [] })] }))).toBe(false);
  expect(painted(el({ children: [el({ shadow: [el()] })] }))).toBe(true);
});

test("text waits for its fonts", () => {
  const root = el({ children: [el({ shadow: [el()] })] });
  fonts.status = "loading";
  try {
    expect(painted(root)).toBe(false);
  } finally {
    fonts.status = "loaded";
  }
  expect(painted(root)).toBe(true);
});

test("an empty frame is never painted", () => {
  expect(painted(el({ box: { top: 0, bottom: 0, left: 0, right: 0 } }))).toBe(false);
});

function manualClock() {
  let now = 0;
  let frames: (() => void)[] = [];
  let timers: { at: number; cb: () => void }[] = [];
  const clock: RevealClock = {
    frame: (cb) => {
      frames.push(cb);
      return cb;
    },
    cancelFrame: (h) => {
      frames = frames.filter((f) => f !== h);
    },
    later: (cb, ms) => {
      const t = { at: now + ms, cb };
      timers.push(t);
      return t;
    },
    cancelLater: (h) => {
      timers = timers.filter((t) => t !== h);
    },
    now: () => now,
  };
  const step = (ms = 16) => {
    now += ms;
    const run = frames;
    frames = [];
    for (const f of run) f();
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.cb();
  };
  return { clock, step };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test("the frame is held until painted, then fades, then lets go", async () => {
  const root = el();
  const { clock, step } = manualClock();
  let ready = false;
  holdUntilFirstScreen(root as unknown as HTMLElement, () => ready, {
    clock,
    painted: (_r, r) => r,
    images: () => [],
  });
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("pending");
  step();
  step();
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("pending");
  ready = true;
  step();
  await flush();
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("shown");
  step(300);
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBeNull();
});

test("a book that never says it is painted is shown after the timeout", () => {
  const root = el();
  const { clock, step } = manualClock();
  holdUntilFirstScreen(root as unknown as HTMLElement, () => false, { clock, timeoutMs: 100, images: () => [] });
  for (let i = 0; i < 5; i++) step(16);
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("pending");
  step(40);
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("shown");
});

test("cancelling lets go at once, and nothing runs after", async () => {
  const root = el();
  const { clock, step } = manualClock();
  let checks = 0;
  const cancel = holdUntilFirstScreen(root as unknown as HTMLElement, () => true, {
    clock,
    painted: () => {
      checks++;
      return false;
    },
    images: () => [],
  });
  step();
  cancel();
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBeNull();
  step();
  step(5000);
  await flush();
  expect(checks).toBe(1);
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBeNull();
});

test("a claimed reveal shows the content at once and tells the claim", async () => {
  const root = el();
  const { clock, step } = manualClock();
  const claim = claimFirstScreen();
  let told = false;
  void claim.painted.then(() => (told = true));
  holdUntilFirstScreen(root as unknown as HTMLElement, () => true, {
    clock,
    painted: (_r, r) => r,
    images: () => [],
  });
  step();
  await flush();
  expect(told).toBe(true);
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBeNull();
  // Taken once: the next book fades as usual.
  const next = el();
  holdUntilFirstScreen(next as unknown as HTMLElement, () => true, { clock, painted: (_r, r) => r, images: () => [] });
  step();
  await flush();
  expect(next.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("shown");
});

test("a released claim leaves the reveal its fade", async () => {
  const root = el();
  const { clock, step } = manualClock();
  claimFirstScreen().release();
  holdUntilFirstScreen(root as unknown as HTMLElement, () => true, { clock, painted: (_r, r) => r, images: () => [] });
  step();
  await flush();
  expect(root.getAttribute(FIRST_SCREEN_ATTRIBUTE)).toBe("shown");
});
