// The shell's one motion primitive (docs/ui/1030): layout changes in one step,
// and what moved is carried from where it was to where it is by a transform
// the compositor runs. Nothing here animates a width, a left or a padding, so
// no frame of the motion lays anything out.
//
// The pure half (offsets, scale, the ghost's box) is here where a test reads
// it; the DOM half only measures, commits and calls Element.animate.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MotionTiming {
  duration: number;
  easing: string;
}

// The fallback when the curve token cannot be read or the engine refuses a
// linear() easing: the token's own fallback (styles.css --spring-soft-curve).
export const FALLBACK_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

/** Whether the reader asked for less motion; true also where there is no window to ask. */
export function reducesMotion(win: Window | null | undefined = globalThis.window): boolean {
  if (!win?.matchMedia) return true;
  return win.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Whether the engine can run a transform animation from script at all. */
export function canAnimate(el: Element | null | undefined): boolean {
  return !!el && typeof (el as HTMLElement).animate === "function";
}

// A duration token (`--duration-spring: 520ms`) and a curve token, read off the
// root so the motion here keeps the numbers the CSS transitions use.
export function motionTiming(durationToken: string, curveToken: string, doc: Document = document): MotionTiming {
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  const duration = parseDuration(style?.getPropertyValue(durationToken) ?? "") ?? 400;
  const easing = style?.getPropertyValue(curveToken).trim() || FALLBACK_EASING;
  return { duration, easing };
}

export function parseDuration(value: string): number | null {
  const v = value.trim();
  const ms = /^([\d.]+)ms$/.exec(v);
  if (ms) return Number(ms[1]);
  const s = /^([\d.]+)s$/.exec(v);
  if (s) return Number(s[1]) * 1000;
  return null;
}

// Which point of a box is carried: its top left (a card whose left edge moves)
// or its centre (something centred on a column whose width changes).
export type FlipAnchor = "start" | "center";

/** The translation that puts an element now at `after` back where it was, at `before`. */
export function flipOffset(before: Box, after: Box, anchor: FlipAnchor = "start"): { dx: number; dy: number } {
  if (anchor === "center") {
    return {
      dx: before.left + before.width / 2 - (after.left + after.width / 2),
      dy: before.top + before.height / 2 - (after.top + after.height / 2),
    };
  }
  return { dx: before.left - after.left, dy: before.top - after.top };
}

// Whether an offset is worth a motion at all: sub-pixel drift is rounding.
export function moved(offset: { dx: number; dy: number }): boolean {
  return Math.abs(offset.dx) >= 0.5 || Math.abs(offset.dy) >= 0.5;
}

/**
 * A ghost carried from an element's old box to its new one: the transform it
 * ends on, and the box it is drawn at. A content that scales with its width (a
 * page fitted to its column) scales by the ratio of the widths, from the top
 * left; one that keeps its size (a fitted page held by its height, a reflowed
 * text) keeps scale 1 and moves its centre to the new box's centre. When the
 * ghost shrinks it is drawn taller than the old box, by the inverse of the
 * scale, so it still reaches the bottom of the new one.
 */
export function ghostMotion(before: Box, after: Box, scales: boolean): {
  width: number;
  height: number;
  dx: number;
  dy: number;
  scale: number;
} {
  const scale = scales && before.width > 0 ? after.width / before.width : 1;
  const height = scale < 1 ? before.height / scale : before.height;
  const dx = after.left - before.left + (scales ? 0 : (after.width - before.width) / 2);
  const dy = after.top - before.top;
  return { width: before.width, height, dx, dy, scale };
}

/** Animate a transform with the engine's curve, falling back to a plain cubic-bezier. */
export function animateTransform(
  el: Element,
  frames: Keyframe[],
  timing: MotionTiming,
  extra: KeyframeAnimationOptions = {},
): Animation | null {
  if (!canAnimate(el)) return null;
  const opts = { duration: timing.duration, easing: timing.easing, fill: "both" as const, ...extra };
  try {
    return el.animate(frames, opts);
  } catch {
    // An engine without linear() easing throws on it.
    return el.animate(frames, { ...opts, easing: FALLBACK_EASING });
  }
}

export function rect(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

// An element says how it is carried with `data-flip-anchor="center"`.
export function anchorOf(el: Element): FlipAnchor {
  return el.getAttribute("data-flip-anchor") === "center" ? "center" : "start";
}

/**
 * Measure `targets`, run `commit` (which must change the DOM synchronously),
 * measure again, and slide each target that moved from its old place to its new
 * one. Returns the running animations and each target's new box, measured
 * before any transform was applied to it.
 */
export function flipMove(
  targets: readonly Element[],
  commit: () => void,
  timing: MotionTiming,
  paused = false,
): { animations: Animation[]; after: Box[] } {
  const before = targets.map(rect);
  commit();
  const after = targets.map(rect);
  const animations: Animation[] = [];
  targets.forEach((el, i) => {
    if (!el.isConnected) return;
    const off = flipOffset(before[i], after[i], anchorOf(el));
    if (!moved(off)) return;
    const a = animateTransform(el, [{ transform: `translate(${off.dx}px, ${off.dy}px)` }, { transform: "none" }], timing);
    if (!a) return;
    if (paused) a.pause();
    animations.push(a);
  });
  return { animations, after };
}

// A frame is on time when it comes within this factor of the shortest gap
// seen so far (the display's own frame). The motion waits at least
// STEADY_MIN_MS: the raster and GPU upload a change costs happen off the main
// thread, where frame callbacks still arrive on time. After STEADY_MAX_MS it
// starts regardless.
const STEADY_FACTOR = 1.5;
const STEADY_RUN = 2;
const STEADY_MIN_MS = 64;
const STEADY_MAX_MS = 160;

/**
 * Run `then` once the frames a change costs are over: some time has passed
 * and two frames in a row have come on time. A change that has just laid
 * out, rastered or uploaded something large holds its motion at the first
 * keyframe (paused animations) until then, so none of those frames is
 * dropped from the motion itself.
 */
export function whenSteady(win: Window, then: () => void): void {
  if (!win.requestAnimationFrame) {
    then();
    return;
  }
  let first = -1;
  let last = -1;
  let shortest = Infinity;
  let steady = 0;
  const tick = (now: number) => {
    if (first < 0) first = now;
    if (last >= 0) {
      const gap = now - last;
      shortest = Math.min(shortest, gap);
      steady = gap <= shortest * STEADY_FACTOR ? steady + 1 : 0;
    }
    last = now;
    const elapsed = now - first;
    if ((steady >= STEADY_RUN && elapsed >= STEADY_MIN_MS) || elapsed >= STEADY_MAX_MS) then();
    else win.requestAnimationFrame(tick);
  };
  win.requestAnimationFrame(tick);
}

/** Resolves when every animation has ended, whether it finished or was cancelled. */
export function settled(animations: readonly Animation[]): Promise<void> {
  return Promise.all(animations.map((a) => a.finished.then(() => undefined, () => undefined))).then(() => undefined);
}
