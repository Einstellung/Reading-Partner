// When the parts of a book's flight happen (flight.ts), and the two waits it
// makes: for the page's box to stop moving, and for the page to be painted.
// No DOM here; the frame clock is passed in so the waits are testable.

// Material's emphasized curve: quick away from rest, long settle.
export const EASE = "cubic-bezier(0.2, 0, 0, 1)";

// Cover to page, from the press, toward where the page is predicted to be
// (geometry.ts predictPaper). The shelf goes under the frame's colour over
// SCRIM_SHARE of it. If the page holds still somewhere else, the flight bends
// onto it from where it is drawn, over what is left of it or CORRECT_MS.
export const OPEN_MS = 460;
export const SCRIM_SHARE = 0.4;
export const CORRECT_MS = 220;
// The paper under the cover comes up over the first stretch, so the cover's
// rounded corners never show a square sheet behind them.
export const PAPER_IN_SHARE = 0.15;
// Page to cover. The page dissolves into its paper over the first
// CONTENT_OUT_SHARE (then the shelf is committed under the overlay and the
// paper shrinks into the cell over the rest), and the cover comes up on the
// paper over the first COVER_IN_SHARE.
export const CLOSE_MS = 380;
export const CONTENT_OUT_SHARE = 0.2;
export const COVER_IN_SHARE = 0.3;
// With no cell to land in, the shelf comes back through the overlay over this.
export const SHELF_IN_MS = 200;
// The cover lifting off the painted page.
export const REVEAL_MS = 180;
// How long the cover stands in for a page that is not painted yet.
export const HOLD_CAP_MS = 2000;
// A flight starts two frames in: the emphasized curve leaves rest at zero
// speed, and its first frame has to show the cover already moving.
export const FIRST_FRAME_MS = 32;
// No cover to fly from or to, and reduced motion: a cross-fade.
export const PLAIN_MS = 180;
export const REDUCED_MS = 150;

export interface FrameClock {
  frame(cb: () => void): unknown;
  cancelFrame(handle: unknown): void;
  now(): number;
}

export const browserFrames: FrameClock = {
  frame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (h) => cancelAnimationFrame(h as number),
  now: () => performance.now(),
};

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

function same(a: Box, b: Box, eps: number): boolean {
  return (
    Math.abs(a.left - b.left) <= eps &&
    Math.abs(a.top - b.top) <= eps &&
    Math.abs(a.width - b.width) <= eps &&
    Math.abs(a.height - b.height) <= eps
  );
}

// Calls `done` with the box once `measure` has read the same one on `frames`
// consecutive frames (an engine places its pages over several), or with the
// last box read (null if none) after `timeoutMs`. Returns the cancel.
export function whenStable<T extends Box>(
  measure: () => T | null,
  done: (box: T | null) => void,
  { clock = browserFrames, frames = 2, timeoutMs = 1500, eps = 0.5 }: {
    clock?: FrameClock;
    frames?: number;
    timeoutMs?: number;
    eps?: number;
  } = {},
): () => void {
  const start = clock.now();
  let last: T | null = null;
  let run = 0;
  let handle: unknown = null;
  let over = false;
  const tick = () => {
    handle = null;
    if (over) return;
    const box = measure();
    if (box && box.width > 0 && box.height > 0) {
      run = last && same(last, box, eps) ? run + 1 : 1;
      last = box;
      if (run >= frames) {
        over = true;
        done(box);
        return;
      }
    } else {
      run = 0;
    }
    if (clock.now() - start >= timeoutMs) {
      over = true;
      done(last);
      return;
    }
    handle = clock.frame(tick);
  };
  handle = clock.frame(tick);
  return () => {
    over = true;
    if (handle !== null) clock.cancelFrame(handle);
  };
}

// When the cover lifts off the page: once it has landed and the page under it
// is painted, or HOLD_CAP_MS after it landed if the page is still not there —
// the cover is the loading state until then, never an empty sheet.
export interface RevealGate {
  landed(): void;
  painted(): void;
  // Whether the reveal has been called.
  done(): boolean;
  cancel(): void;
}

export function createRevealGate(
  reveal: (why: "painted" | "cap") => void,
  {
    later = (cb: () => void, ms: number) => setTimeout(cb, ms),
    cancelLater = (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
    capMs = HOLD_CAP_MS,
  }: {
    later?: (cb: () => void, ms: number) => unknown;
    cancelLater?: (h: unknown) => void;
    capMs?: number;
  } = {},
): RevealGate {
  let isLanded = false;
  let isPainted = false;
  let fired = false;
  let cap: unknown = null;
  const fire = (why: "painted" | "cap") => {
    if (fired) return;
    fired = true;
    if (cap !== null) cancelLater(cap);
    cap = null;
    reveal(why);
  };
  return {
    landed() {
      if (isLanded || fired) return;
      isLanded = true;
      if (isPainted) fire("painted");
      else cap = later(() => fire("cap"), capMs);
    },
    painted() {
      isPainted = true;
      if (isLanded) fire("painted");
    },
    done: () => fired,
    cancel() {
      fired = true;
      if (cap !== null) cancelLater(cap);
      cap = null;
    },
  };
}
