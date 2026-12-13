// The reader's touch router, everything of it that touches the DOM. Attached to
// the scroll container the EmbedPDF viewport mounted; the component next door in
// EmbedPdfView.tsx does nothing but wait for that element to appear and call
// this, so the whole of the routing lives in one place a test can reach.
//
// None of the physics is here. touch-routing.ts holds the pen/finger table,
// vertical-gesture.ts the follow-scroll with its inertia and its bounce,
// paged-gesture.ts the page flip, rubber-band.ts the spring — all pure, all
// tested on their own. This file is the wiring: which element, which listener
// with which flags, which rAF, and which command becomes which write.

import type { MutableRefObject } from "react";

import {
  initGestureState,
  stepGesture,
  type GestureCommand,
  type GestureInput,
  type GestureState,
} from "./paged-gesture";
import {
  planPointer,
  pointerKindOf,
  routesAsContact,
  toolKindOf,
  touchGestureMode,
  multiTouchLatch,
  pinchHandsOff,
  fingerLockAfterPen,
  fingerVerdict,
  centroidOf,
  shouldClearGestureSelection,
  shouldHandEngineTheUp,
  type PointerPlan,
} from "./touch-routing";
import {
  initVerticalState,
  stepVertical,
  verticalNeedsFrames,
  type VerticalCommand,
  type VerticalInput,
  type VerticalState,
} from "./vertical-gesture";
import {
  BAND_REST,
  bandAtRest,
  bandTransform,
  stepBandSpring,
  type BandOffset,
} from "./rubber-band";
import { INDICATOR_FADE_AFTER_MS, thumbMetrics } from "./scroll-indicator";
import { IDLE, LONG_PRESS_MS, pressStep, type PressEvent, type PressState } from "./press";
import type { PagedGestureCtx } from "./context";

// Where nothing under the router reads a hold (ctx.textSelect is null: the
// phone's paged column, which runs its own press reducer), a finger that dwells
// this long in the paged flip is taken off the page turn, so the reader's own
// hold, which fires later, never has a turn under it.
const PAGED_LONG_PRESS_MS = 450;

// Pointer events on the scroll container are routed by device type and finger
// count — decisions CSS touch-action cannot make (it cannot tell pen from
// finger, or one finger from two).
//
// Which pointers this router drives as its own contacts is routesAsContact's call:
// fingers always, the stylus only while the navigation lock is on (there it is
// a finger in every respect), the mouse never — so the desktop is untouched.
// Everything else falls straight through to the engine's drawing / selection
// paths.
//
// Contact count decides the gesture (touch-routing.ts holds the table):
//   1  the single-pointer machines below (scroll / draw / page flip);
//   2  pinch — zoom is the engine's own ZoomGestureWrapper, which drives itself
//      off raw touch events and never consults the interaction manager, so it
//      keeps working while every finger pointer event is eaten here; the pan
//      that goes with it follows the two-finger centroid;
//   3+ swallowed whole, reserved for a future gesture.
// A gesture that ever had two fingers stays locked until the last finger lifts,
// so 2 -> 3 -> 2 is one gesture and the leftover finger never becomes a scroll.
//
// Blocking is per pointer (stopPropagation in the capture phase), not the
// interaction manager's global pause: pause would also stop a pen mid-stroke,
// and the resting hand has to go dead while the pen keeps drawing (the pen lock
// above does that). Invariant: a finger whose pointerdown reached the engine
// always gets its pointerup too, or the engine's per-page selection handler
// keeps a stale text anchor.
//
// There is no palm rejection: iPadOS withholds touch from the page while the
// Pencil is down and reports no usable contact geometry, so palm suppression is
// neither possible nor needed here (docs/pitfall/39).
//
// Both layouts get the single pointer's job from the same planPointer call, so
// the two branches cannot drift apart on the routing policy or on when the
// engine is shut off (an annotation tool pauses it at pointerdown, before the
// stroke's lead-in can leave ink; with no drawing tool active the pause waits
// for the commit so a stationary tap still reaches the engine).
//
// Vertical (continuous) mode — the main path: a finger planned as "scroll" runs
// the pure vertical machine (vertical-gesture.ts), which captures the pointer,
// follows the finger by setting scrollTop/scrollLeft and coasts on release.
// Because the page divs carry touch-action:none in every mode, native scroll is
// impossible over a page, so the scroll is driven in JS. A finger planned as
// "draw" (annotation tool, no stylus seen) is left alone and reaches the
// annotation layer.
//
// Paged (horizontal flip) mode: runs the pure gesture machine (paged-gesture.ts)
// on finger pointers — follow-finger drags set scrollLeft, a committed turn goes
// through turnToPage (centre the page, re-lock fit-page), a magnified page pans,
// and a swipe with nowhere to go rubber-bands instead of freezing.
//
// The hold, in both layouts (docs/82): a finger that stays put on the words for
// LONG_PRESS_MS selects them, through the same press reducer the phone's column
// runs (press.ts), whatever tool is in the rack — except the navigation lock,
// under which nothing selects. The hold is taken here because the finger is:
// it has to come off the follow, the page flip and the engine before the drag
// that grows the selection can move anything. What the words are and how the
// selection is painted is the view's (ctx.textSelect). While a selection is up,
// the next press only puts it away: the engine never hears of it, a tap under
// it does nothing else, and a swipe in the paged flip springs back.
// Marker on the synthetic pointerup that closes out the engine's selection
// anchor on gesture takeover so capture-phase tap listeners above the
// viewport (use-reader-chrome.ts) never mistake it for a real finger lift.
export const SYNTHETIC_ENGINE_POINTER_UP = Symbol.for("rp.syntheticEnginePointerUp");

export function attachTouchRouter(
  el: HTMLDivElement,
  { documentId, ctx }: { documentId: string; ctx: MutableRefObject<PagedGestureCtx> },
): () => void {
  // --- contact bookkeeping (shared by both layout machines) -----------
  // Live contacts this router drives, in arrival order (fingers always, and
  // the stylus under the navigation lock). Its size is the finger count the
  // gesture rules run on. Each carries the plan it landed with, so a tool
  // change mid-gesture can never split one pointer's lifetime across two
  // policies.
  const fingers = new Map<number, { x: number; y: number; plan: PointerPlan }>();
  // Fingers whose pointerdown the engine saw, so their pointerup is let
  // through even if the gesture has since been taken over — and, when the
  // router takes the gesture over instead, so the engine can be handed that
  // up itself. The element is the one the down was dispatched on, which is
  // where the synthetic up has to go.
  const engineSaw = new Map<
    number,
    { target: EventTarget; type: string; x: number; y: number }
  >();
  // True only while the synthetic pointerup below is being dispatched: it
  // travels through this router's own listeners on the way to the page.
  let synthesizing = false;
  // Most recent contact added to `fingers`, preserved if single-touch recovery
  // prunes stale leaked contacts.
  let lastFingerId: number | null = null;
  // Latched once a second finger lands, cleared when the glass is empty.
  let multiTouch = false;
  // Latched when a pen lands on top of resting fingers: they are dead until
  // they all lift.
  let penLock = false;
  // Whether a text selection was already on screen when this gesture began
  // (a pen selection with its AI menu open must survive a finger scroll).
  let hadSelectionAtStart = false;
  // Centroid the two-finger pan measures from.
  let panBase: { x: number; y: number } | null = null;

  // --- paged (horizontal flip) gesture machine state ------------------
  let state: GestureState = initGestureState();
  let captured = false;
  let capturedId: number | null = null;
  let enginePaused = false;
  let dragStartScrollLeft = 0;
  let dragStartPage = 1;
  let lpTimer = 0;
  // A drag that began by putting a selection away: it turns no page.
  let dragDismisses = false;
  // Rubber band: a CSS translate on the scroll content, sprung back by rAF.
  let band: BandOffset = BAND_REST;
  let bandRaf = 0;

  // --- vertical follow-finger scroll state ----------------------------
  // The machine holds the phase, the follow origin, the velocity, the
  // inertia and the overscroll; this side owns only the rAF that drives
  // them forward and the two elements they are painted on.
  let vState: VerticalState = initVerticalState();
  let flingRaf = 0;
  let flingLast = 0;
  // Fingers whose gesture this router took over mid-flight (the survivor of
  // a pinch): the engine never saw their pointerdown, so it must not see
  // their pointerup either.
  const orphaned = new Set<number>();

  // --- the hold --------------------------------------------------------
  // The press under the finger (press.ts), and where it went down: the word a
  // hold selects is the one it was held on.
  let press: PressState = IDLE;
  let pressAt: { x: number; y: number } | null = null;
  let holdTimer = 0;
  // The finger growing a selection, from the hold to its lift.
  let selecting: number | null = null;
  // Fingers whose down only put a selection away.
  const dismissing = new Set<number>();

  const clearLp = () => {
    if (lpTimer) {
      window.clearTimeout(lpTimer);
      lpTimer = 0;
    }
  };
  // The engine's pointer pipeline is paused only for the single-finger
  // paths that need it (an annotation tool must not start a stroke under a
  // scrolling finger). Everything multi-touch blocks per pointer instead.
  const pauseEngine = () => {
    if (!enginePaused) {
      ctx.current.interaction?.pause();
      enginePaused = true;
    }
  };
  const resumeEngine = () => {
    if (enginePaused) {
      ctx.current.interaction?.resume();
      enginePaused = false;
    }
  };
  const releaseCapture = () => {
    captured = false;
    if (capturedId !== null) {
      try {
        el.releasePointerCapture(capturedId);
      } catch {
        // The pointer may already be gone; ignore.
      }
      capturedId = null;
    }
  };
  // --- paged rubber band ------------------------------------------------
  // Offset and spring physics live in rubber-band.ts; this side owns the
  // element and the rAF.
  const bandTarget = (): HTMLElement | null => el.firstElementChild as HTMLElement | null;
  const paintBand = () => {
    const t = bandTarget();
    if (!t) return;
    t.style.transform = bandTransform(band);
  };
  const cancelBandSpring = () => {
    if (bandRaf) {
      cancelAnimationFrame(bandRaf);
      bandRaf = 0;
    }
  };
  const setBand = (x: number, y: number) => {
    cancelBandSpring();
    band = { x, y };
    paintBand();
  };
  const clearBand = () => {
    cancelBandSpring();
    if (bandAtRest(band)) return;
    band = BAND_REST;
    paintBand();
  };
  const springBand = () => {
    cancelBandSpring();
    let last = performance.now();
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      band = stepBandSpring(band, dt);
      paintBand();
      if (bandAtRest(band)) {
        bandRaf = 0;
        return;
      }
      bandRaf = requestAnimationFrame(step);
    };
    bandRaf = requestAnimationFrame(step);
  };

  // --- vertical rubber band --------------------------------------------
  // Paged bands the scroll CONTENT; vertical cannot (docs/pitfall/45): a
  // translate on the content changes the container's scrollable overflow,
  // and at the end of a scrollable document the browser's own re-clamp of
  // scrollTop cancels the offset exactly. The scroll container itself is
  // moved instead — its geometry is unaffected by its own transform — and
  // the wrapper around it clips the gap that opens up.
  let vBandY = 0;
  let vBandX = 0;
  const setViewportBand = (x: number, y: number) => {
    if (x === vBandX && y === vBandY) return;
    vBandX = x;
    vBandY = y;
    // Same rule as the paged band: a plain style write, never a CSS
    // transition (docs/pitfall/41), and cleared to "" at rest.
    el.style.transform = bandTransform({ x, y });
  };
  const clearViewportBand = () => setViewportBand(0, 0);

  // --- scroll indicator -------------------------------------------------
  // Fades in on movement and out again when it stops. Driven off the
  // container's own scroll event, so it follows a page jump and the
  // engine's smooth scrolls as well as a finger.
  let indicatorTimer = 0;
  const hideIndicator = () => {
    indicatorTimer = 0;
    const bar = ctx.current.indicator;
    if (bar) bar.style.opacity = "0";
  };
  const paintIndicator = () => {
    // A selection that stays rides along with the pages; its handles follow.
    ctx.current.textSelect?.moved();
    const bar = ctx.current.indicator;
    if (!bar) return;
    const m = thumbMetrics(el.scrollTop, el.clientHeight, el.scrollHeight);
    if (!m) {
      bar.style.opacity = "0";
      return;
    }
    bar.style.height = `${m.size}px`;
    bar.style.transform = `translateY(${m.offset}px)`;
    bar.style.opacity = "1";
    if (indicatorTimer) window.clearTimeout(indicatorTimer);
    indicatorTimer = window.setTimeout(hideIndicator, INDICATOR_FADE_AFTER_MS);
  };

  const setTouchLock = (locked: boolean) => {
    el.style.touchAction = locked ? "none" : "";
    // Switching layout mid-gesture must not leave a band offset behind.
    clearBand();
    clearViewportBand();
  };
  ctx.current.setTouchLock = setTouchLock;
  ctx.current.viewport = el;
  setTouchLock(ctx.current.paged);

  // --- selection hygiene ----------------------------------------------
  const hasSelection = (): boolean => {
    try {
      return (ctx.current.selection?.getBoundingRects(documentId).length ?? 0) > 0;
    } catch {
      return false;
    }
  };
  // Drop a selection this finger gesture caused on its way in: the engine
  // can start a text drag inside the few px before the gesture is taken
  // over. A selection that was already there is left alone.
  const dropGestureSelection = () => {
    if (shouldClearGestureSelection(hadSelectionAtStart, hasSelection())) {
      ctx.current.selection?.clear(documentId);
    }
  };
  // Hand the engine the pointerup it is owed for a pointer this router is
  // taking over. Without it the engine's per-page text handler keeps the
  // anchor it armed at pointerdown — the capture retargets every later event
  // to the viewport, so its own up never comes — and the next move it does
  // see selects everything between that stale anchor and the pointer
  // (docs/pitfall/38). Dropping the selection does not do this: that clears
  // the plugin, not the handler holding the anchor.
  const handEngineTheUp = (id: number) => {
    const seen = engineSaw.get(id);
    if (!seen || !shouldHandEngineTheUp(seen !== undefined, enginePaused)) return;
    engineSaw.delete(id);
    synthesizing = true;
    try {
      const ev = new PointerEvent("pointerup", {
        pointerId: id,
        pointerType: seen.type,
        bubbles: true,
        cancelable: true,
        clientX: seen.x,
        clientY: seen.y,
      });
      (ev as unknown as Record<symbol, boolean>)[SYNTHETIC_ENGINE_POINTER_UP] = true;
      seen.target.dispatchEvent(ev);
    } finally {
      synthesizing = false;
    }
  };

  // --- paged apply / feed ---------------------------------------------
  const apply = (cmds: GestureCommand[]) => {
    const scroll = ctx.current.scroll;
    for (const c of cmds) {
      if (c.type === "capture") {
        captured = true;
        capturedId = c.id;
        // Before the pause and the capture, both of which cut the engine off
        // from this pointer for good.
        handEngineTheUp(c.id);
        try {
          el.setPointerCapture(c.id);
        } catch {
          // Best effort — the pause below is the real selection guard.
        }
        pauseEngine();
        dropGestureSelection();
        dragStartScrollLeft = el.scrollLeft;
        dragStartPage = scroll?.getCurrentPage() ?? 1;
        dragDismisses = dismissing.has(c.id);
      } else if (c.type === "dragMove") {
        el.scrollLeft = dragStartScrollLeft - c.dx;
      } else if (c.type === "panMove") {
        el.scrollLeft -= c.dx;
        el.scrollTop -= c.dy;
      } else if (c.type === "bandMove") {
        setBand(c.dx, c.dy);
      } else if (c.type === "bandEnd") {
        springBand();
      } else if (c.type === "dragEnd") {
        const total = scroll?.getTotalPages() ?? 1;
        const turn = dragDismisses ? 0 : c.turn;
        const target = Math.min(Math.max(dragStartPage + turn, 1), total);
        // Always through turnToPage: it centres the page and re-locks
        // fit-page, so a turn out of a temporary magnification lands on one
        // whole page again.
        ctx.current.turnToPage?.(target);
        captured = false;
      }
    }
  };

  const feed = (input: GestureInput, e?: Event) => {
    const scroll = ctx.current.scroll;
    const page = scroll?.getCurrentPage() ?? 1;
    const total = scroll?.getTotalPages() ?? 1;
    const r = stepGesture(state, input, {
      zoomedIn: ctx.current.zoomedIn,
      width: el.clientWidth || window.innerWidth,
      canTurnPrev: page > 1,
      canTurnNext: page < total,
      canPanLeft: el.scrollLeft > 1,
      canPanRight: el.scrollLeft < maxScrollLeft() - 1,
    });
    state = r.state;
    if (r.commands.some((c) => c.type === "capture")) clearLp();
    apply(r.commands);
    if (captured && e && e.cancelable) e.preventDefault();
    if (state.phase === "idle" || state.phase === "off") {
      resumeEngine();
      releaseCapture();
    }
  };

  // --- vertical scroll helpers ----------------------------------------
  const maxScrollTop = () => Math.max(0, el.scrollHeight - el.clientHeight);
  const clampTop = (v: number) => Math.min(Math.max(v, 0), maxScrollTop());
  const maxScrollLeft = () => Math.max(0, el.scrollWidth - el.clientWidth);
  const clampLeft = (v: number) => Math.min(Math.max(v, 0), maxScrollLeft());
  const cancelFlingRaf = () => {
    if (flingRaf) {
      cancelAnimationFrame(flingRaf);
      flingRaf = 0;
    }
  };

  // --- vertical apply / feed -------------------------------------------
  // The live scroll geometry the machine measures the follow against and
  // clamps both the follow and the coast to.
  const verticalGeometry = () => ({
    scrollTop: el.scrollTop,
    scrollLeft: el.scrollLeft,
    maxScrollTop: maxScrollTop(),
    maxScrollLeft: maxScrollLeft(),
  });
  const applyVertical = (cmds: VerticalCommand[], e?: PointerEvent) => {
    for (const c of cmds) {
      if (c.type === "pause") {
        pauseEngine();
      } else if (c.type === "resume") {
        resumeEngine();
      } else if (c.type === "releaseEnginePointer") {
        handEngineTheUp(c.id);
      } else if (c.type === "dropSelection") {
        dropGestureSelection();
      } else if (c.type === "capture") {
        try {
          el.setPointerCapture(c.id);
        } catch {
          // Best effort — the pause is the real draw guard.
        }
      } else if (c.type === "releaseCapture") {
        if (c.id !== null) {
          try {
            el.releasePointerCapture(c.id);
          } catch {
            // The pointer may already be gone; ignore.
          }
        }
      } else if (c.type === "scrollTo") {
        el.scrollTop = c.top;
        el.scrollLeft = c.left;
      } else if (c.type === "band") {
        setViewportBand(c.x, c.y);
      } else if (c.type === "preventDefault") {
        if (e?.cancelable) e.preventDefault();
      } else if (c.type === "startFling") {
        cancelFlingRaf();
        flingLast = performance.now();
        flingRaf = requestAnimationFrame(flingFrame);
      } else if (c.type === "stopFling") {
        cancelFlingRaf();
      }
    }
  };
  const feedVertical = (input: VerticalInput, e?: PointerEvent) => {
    const r = stepVertical(vState, input, verticalGeometry());
    vState = r.state;
    applyVertical(r.commands, e);
  };
  // One frame of whatever outlives the finger — the inertia, the rubber
  // band springing home, or the inertia being absorbed by it. The machine
  // decides when there is nothing left to do; this side only keeps asking
  // for frames while there is (hoisted so applyVertical can schedule it).
  function flingFrame(now: number): void {
    flingRaf = 0;
    const dt = now - flingLast;
    flingLast = now;
    feedVertical({ type: "flingFrame", dt });
    if (verticalNeedsFrames(vState)) flingRaf = requestAnimationFrame(flingFrame);
  }
  // --- the hold -----------------------------------------------------------
  const clearHold = () => {
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
  };
  // The finger is taken away mid-hold or mid-drag (a second finger, a pen, a
  // layout switch): nothing it began stays.
  function cancelHold(): void {
    clearHold();
    if (selecting !== null) {
      selecting = null;
      ctx.current.textSelect?.cancel();
    }
    press = IDLE;
    pressAt = null;
  }
  // The hold fired on the words: the finger selects from here on. It leaves
  // both machines (the follow and the flip may not move the page under the
  // drag) and the engine, which heard it go down and would otherwise begin a
  // text selection of its own from the drag (docs/pitfall/38).
  function startSelecting(id: number): void {
    const ts = ctx.current.textSelect;
    const at = pressAt;
    if (!ts || !at || !fingers.has(id) || !ts.begin(at.x, at.y)) {
      press = IDLE;
      return;
    }
    selecting = id;
    if (ctx.current.paged) feed({ type: "longpress", id });
    else feedVertical({ type: "pointercancel", id });
    handEngineTheUp(id);
    dropGestureSelection();
    try {
      el.setPointerCapture(id);
    } catch {
      // The pointer may already be gone; its up still ends the selection.
    }
  }
  function feedPress(event: PressEvent, at?: { x: number; y: number }): void {
    const ts = ctx.current.textSelect;
    const next = pressStep(press, event);
    press = next.state;
    if (press.phase !== "pressed") clearHold();
    switch (next.effect) {
      case "arm": {
        // Only a down arms the hold.
        if (event.kind !== "down") break;
        const id = event.pointerId;
        // The timer is what measured the wait, so the hold is stamped with it;
        // a millisecond over, because a fractional timestamp plus the wait
        // does not always subtract back to exactly the wait.
        const due = event.t + LONG_PRESS_MS + 1;
        holdTimer = window.setTimeout(() => {
          holdTimer = 0;
          feedPress({ kind: "hold", pointerId: id, t: due });
        }, LONG_PRESS_MS);
        break;
      }
      case "start-mark":
        startSelecting(event.pointerId);
        break;
      case "extend-mark":
        if (at) ts?.extend(at.x, at.y);
        break;
      case "commit-mark":
        selecting = null;
        ts?.commit();
        break;
      case "abandon-mark":
        selecting = null;
        ts?.cancel();
        break;
      default:
        // A tap is the page's and the engine's to read, as it always was.
        break;
    }
    if (press.phase === "idle") pressAt = null;
  }
  // One of the machines took the finger (a scroll or a turn committed, or the
  // finger grabbed a coasting page): it is not a hold any more.
  const yieldIfTaken = (id: number) => {
    if (press.phase !== "pressed" || press.pointerId !== id) return;
    const taken = ctx.current.paged ? captured : vState.phase === "scroll" && vState.id === id;
    if (taken) feedPress({ kind: "yield", pointerId: id });
  };

  // Everything the two one-finger machines hold: inertia, the long-press
  // timer, the paged machine's phase, the rubber band, the pointer capture
  // and the engine pause. Dropped as one unit, unconditionally — a caller
  // that reset half of it (or reset the paged machine only while paged was
  // still the live layout) would leave a phase behind that the next gesture
  // inherits.
  const resetGestures = () => {
    clearLp();
    cancelHold();
    state = initGestureState();
    captured = false;
    // A band in flight is dropped outright: leaving a transform on the
    // element the pinch preview also writes would offset the zoom anchor.
    clearBand();
    releaseCapture();
    orphaned.clear();
    feedVertical({ type: "reset" });
    clearViewportBand();
  };
  ctx.current.resetGestures = resetGestures;

  // The one-finger gesture loses the glass (a second finger, a pen). Both
  // machines go idle and the engine gets its pipeline back
  // — from here on the fingers are blocked one pointer at a time, which
  // leaves a pen free to keep drawing.
  const suspendFingerGesture = () => {
    clearLp();
    if (
      ctx.current.paged &&
      state.primary !== null &&
      (state.phase === "drag" || state.phase === "pan" || state.phase === "band")
    ) {
      // Spring the drag back before dropping it, so the page does not stay
      // parked half-turned.
      feed({ type: "pointercancel", id: state.primary });
    }
    resetGestures();
  };
  // The pinch is down to its last finger. That finger keeps moving the page
  // as a one-finger pan, from where it is — no jump, and no waiting for the
  // glass to empty. The gesture is synthesized, not replayed: the machine
  // gets a pointerdown at the finger's live position with `takeover`, which
  // skips the slop and starts following on the next move.
  const handOffToOneFinger = () => {
    const id = [...fingers.keys()][0];
    const f = fingers.get(id);
    if (f === undefined) return;
    const plan = f.plan;
    // The pinch already dropped whatever the fingers selected on the way in;
    // whatever is on screen now predates this gesture and must survive it.
    hadSelectionAtStart = hasSelection();
    // The engine never saw this pointer's down (the pinch swallowed it), so
    // it must not see its up either.
    orphaned.add(id);
    const t = performance.now();
    if (ctx.current.paged) {
      feed({ type: "pointerdown", id, x: f.x, y: f.y, t, takeover: true });
    } else {
      feedVertical({
        type: "pointerdown",
        id,
        x: f.x,
        y: f.y,
        t,
        plan,
        takeover: true,
      });
    }
  };
  // Two-finger pan: the content follows the centroid of the two fingers.
  // Zoom is the engine's wrapper; this only moves the scroll container, and
  // the wrapper resolves its zoom anchor against the live scroll position
  // when the pinch commits, so the two compose.
  const resetPanBase = () => {
    panBase = null;
  };
  const panStep = () => {
    const c = centroidOf([...fingers.values()]);
    if (!c) return;
    if (panBase) {
      el.scrollTop = clampTop(el.scrollTop - (c.y - panBase.y));
      el.scrollLeft = clampLeft(el.scrollLeft - (c.x - panBase.x));
    }
    panBase = c;
  };
  // --- shared dispatch ------------------------------------------------
  // Eat the event here: the engine's page providers sit below this capture
  // listener, so stopping propagation is a per-contact block (unlike the
  // interaction manager's pause, which is global and would freeze the pen).
  const swallow = (e: PointerEvent) => {
    e.stopPropagation();
  };

  // A stylus the router does not drive outranks every finger on the glass:
  // the finger scroll and its fling stop dead, and the fingers already down
  // go inert until they lift, so the hand a user writes with cannot
  // interrupt the stroke. Under the navigation lock the stylus is a contact
  // like any other and never gets here.
  const onPenDown = () => {
    feedVertical({ type: "cancelFling" });
    if (fingers.size > 0) suspendFingerGesture();
    penLock = fingerLockAfterPen(penLock, true, fingers.size);
    resetPanBase();
  };

  const onDown = (e: PointerEvent) => {
    // Unreachable today: handEngineTheUp only ever synthesizes a pointerup, so
    // nothing this router dispatches can arrive here. Kept as insurance for the
    // day it synthesizes more, which is why no test covers this line.
    if (synthesizing) return;
    const kind = pointerKindOf(e.pointerType);
    const tool = toolKindOf(ctx.current.tool);
    // Whether this pointer becomes one of our contacts is latched here, by
    // the `fingers` map: toggling the navigation lock mid-gesture can never
    // split one pointer's lifetime across the two code paths.
    // One plan for both layouts and both devices: what this pointer is for,
    // whether the engine has to be shut off before it can mark the page, and
    // whether the engine may watch it move at all.
    const plan = planPointer(tool, kind);
    // A selection is up from an earlier hold: any press puts it away (docs/82).
    // A finger's does nothing else; a stylus or a mouse goes on as it would.
    const ts = ctx.current.textSelect;
    const putsAway = selecting === null && ts !== null && ts.active();
    if (putsAway) {
      ts.clear();
    }
    if (!routesAsContact(tool, kind)) {
      if (kind === "pen") onPenDown();
      return;
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, plan });
    lastFingerId = e.pointerId;
    if (putsAway) dismissing.add(e.pointerId);
    const wasMulti = multiTouch;
    multiTouch = multiTouchLatch(multiTouch, fingers.size);
    if (fingerVerdict(touchGestureMode(fingers.size), multiTouch, penLock) === "swallow") {
      swallow(e);
      if (!wasMulti) {
        // The one-finger machine hands the gesture over. Entering a pinch
        // also drops whatever that finger selected on the way in; a finger
        // landing under a working pen must not touch the selection.
        suspendFingerGesture();
        if (multiTouch) dropGestureSelection();
      }
      resetPanBase();
      return;
    }
    hadSelectionAtStart = hasSelection();
    // The engine never hears of a press that only puts a selection away.
    const dismiss = dismissing.has(e.pointerId);
    if (dismiss) swallow(e);
    if (ctx.current.paged) {
      if (plan.pauseAtDown) pauseEngine();
      feed({ type: "pointerdown", id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp });
      clearLp();
      // With nothing here reading holds, a dwelling finger at fit-page with
      // no tool in hand is only taken off the page turn (PAGED_LONG_PRESS_MS).
      if (!ts && !dismiss && tool === "none" && !ctx.current.zoomedIn) {
        const id = e.pointerId;
        lpTimer = window.setTimeout(() => feed({ type: "longpress", id }), PAGED_LONG_PRESS_MS);
      }
    } else {
      // The vertical machine takes the plan with the pointer: an annotation
      // tool's plan pauses the engine there.
      feedVertical({
        type: "pointerdown",
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        t: e.timeStamp,
        plan,
      });
    }
    if (ts && !dismiss && plan.holdSelects) {
      pressAt = { x: e.clientX, y: e.clientY };
      feedPress({
        kind: "down",
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        t: e.timeStamp,
        onWords: ts.wordsAt(e.clientX, e.clientY),
        tool: "none",
        primary: true,
      });
      yieldIfTaken(e.pointerId);
    }
    // Only a down the engine actually received owes it an up.
    if (!dismiss && !enginePaused && e.target) {
      engineSaw.set(e.pointerId, {
        target: e.target,
        type: e.pointerType,
        x: e.clientX,
        y: e.clientY,
      });
    }
  };

  const onMove = (e: PointerEvent) => {
    // Unreachable today, for the same reason as the one in onDown: the only
    // event this router synthesizes is a pointerup.
    if (synthesizing) return;
    const f = fingers.get(e.pointerId);
    // Not a contact this router drives: a mouse, a stylus outside the
    // navigation lock, or a finger that landed before this listener existed.
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    const mode = touchGestureMode(fingers.size);
    if (fingerVerdict(mode, multiTouch, penLock) === "swallow") {
      swallow(e);
      if (mode === "pinch" && !penLock) panStep();
      return;
    }
    // The finger growing a selection is the selection's alone.
    if (selecting === e.pointerId) {
      swallow(e);
      if (e.cancelable) e.preventDefault();
      feedPress(
        { kind: "move", pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp },
        { x: e.clientX, y: e.clientY },
      );
      return;
    }
    // Under the navigation lock the engine never sees the drag, so it cannot
    // pull a text selection along behind the scroll. Its pointerdown and
    // pointerup still go through, so a tap under the lock still works. A press
    // that put a selection away is kept from the engine whole.
    if (!f.plan.engineMayDrag || dismissing.has(e.pointerId)) swallow(e);
    if (ctx.current.paged) {
      feed({ type: "pointermove", id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }, e);
    } else {
      feedVertical(
        { type: "pointermove", id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp },
        e,
      );
    }
    if (press.phase === "pressed" && press.pointerId === e.pointerId) {
      feedPress({ kind: "move", pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp });
      yieldIfTaken(e.pointerId);
    }
  };

  const onEnd = (e: PointerEvent, cancelled: boolean) => {
    if (synthesizing) return;
    const leaving = fingers.get(e.pointerId);
    const known = fingers.delete(e.pointerId);
    if (lastFingerId === e.pointerId) lastFingerId = null;
    if (!known && pointerKindOf(e.pointerType) !== "touch") {
      // A pointer this router never drove (a mouse, or a stylus outside the
      // navigation lock): the engine owns its whole lifetime.
      return;
    }
    resetPanBase();
    const owedToEngine = engineSaw.delete(e.pointerId);
    const wasSelecting = selecting === e.pointerId;
    const putAway = dismissing.delete(e.pointerId);
    // A pinch coming down to one finger hands that finger the gesture right
    // here: from the next event on it is an ordinary one-finger contact.
    // The finger that just lifted is still judged as part of the pinch
    // (wasMulti), so the engine does not get its bare pointerup.
    const wasMulti = multiTouch;
    if (pinchHandsOff(multiTouch, fingers.size, penLock)) {
      multiTouch = false;
      handOffToOneFinger();
    }
    // A pointer this router took over mid-gesture: the engine has no
    // matching down for it, so it must not see the up either.
    if (orphaned.delete(e.pointerId)) swallow(e);
    if (!known) {
      swallow(e);
    } else if (penLock) {
      // A pen is working: nothing from the resting hand reaches the engine.
      // Its handlers track no pointerId, so even a bare pointerup would end
      // the stroke the pen is in the middle of.
      swallow(e);
    } else if (wasMulti) {
      // Taken over mid-gesture: the engine only gets this up if it saw the
      // matching down, so its selection handler cannot keep a stale anchor.
      if (!owedToEngine) swallow(e);
    } else if (ctx.current.paged) {
      clearLp();
      feed(
        cancelled
          ? { type: "pointercancel", id: e.pointerId }
          : { type: "pointerup", id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp },
        e,
      );
    } else {
      feedVertical(
        cancelled
          ? { type: "pointercancel", id: e.pointerId }
          : // The release position matters: the last few px between the
            // final pointermove and the lift are part of the throw.
            { type: "pointerup", id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp },
      );
    }
    // The lift that ends a selection's drag, or a press that put one away, is
    // nobody else's: not the engine's, and not a tap on the page below.
    if (wasSelecting || putAway) swallow(e);
    if (press.phase !== "idle") {
      feedPress(
        cancelled
          ? { kind: "cancel", pointerId: e.pointerId }
          : { kind: "up", pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp },
      );
    }
    // Belt to the navigation lock's braces: the engine saw this pointer's
    // down even though it never saw it move, and a bare down can still leave
    // a caret behind. A selection that predates the gesture is kept.
    if (leaving && !leaving.plan.engineMayDrag) dropGestureSelection();
    multiTouch = multiTouchLatch(multiTouch, fingers.size);
    penLock = fingerLockAfterPen(penLock, false, fingers.size);
    // Dead today: every pointer that reaches engineSaw is in `fingers`, and every
    // one of those passes the engineSaw.delete above on its way out, so the map
    // is already empty when the last finger leaves. Kept because a future path
    // that drops a contact without ending it would leak an entry, and a stale
    // engineSaw entry hands the engine an up it never asked for.
    if (fingers.size === 0) engineSaw.clear();
  };
  const onUp = (e: PointerEvent) => onEnd(e, false);
  const onCancel = (e: PointerEvent) => onEnd(e, true);
  // The synthetic up is meant for the page below and is stopped here on its
  // way back out, so nothing outside the viewport takes it for a real lift
  // while the finger is still down.
  const containSynthetic = (e: PointerEvent) => {
    if (synthesizing) e.stopPropagation();
  };

  const clearAllContacts = () => {
    fingers.clear();
    engineSaw.clear();
    dismissing.clear();
    multiTouch = false;
    penLock = false;
    lastFingerId = null;
    resetPanBase();
    resetGestures();
  };

  const onWindowPointerEnd = (e: PointerEvent) => {
    if (synthesizing || !fingers.has(e.pointerId)) return;
    const inside =
      typeof Node !== "undefined" &&
      e.target instanceof Node &&
      typeof el.contains === "function" &&
      el.contains(e.target);
    if (!inside) onEnd(e, e.type === "pointercancel");
  };

  const onWindowTouchEnd = (e: TouchEvent) => {
    if ((e.touches?.length ?? 0) === 0 && fingers.size > 0) {
      clearAllContacts();
    }
  };

  const onWindowTouchStart = (e: TouchEvent) => {
    if ((e.touches?.length ?? 0) === 1 && fingers.size > 1) {
      for (const id of [...fingers.keys()]) {
        if (id !== lastFingerId) {
          fingers.delete(id);
          engineSaw.delete(id);
          dismissing.delete(id);
        }
      }
      multiTouch = false;
      penLock = false;
      resetPanBase();
    }
  };

  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      clearAllContacts();
    }
  };

  // Capture phase: see the pointer before the page's PagePointerProvider, and
  // keep receiving moves after it (the container is an ancestor of the page,
  // so events still travel through it even once a page captures the pointer).
  el.addEventListener("pointerdown", onDown, { capture: true });
  el.addEventListener("pointermove", onMove, { capture: true, passive: false });
  el.addEventListener("pointerup", onUp, { capture: true });
  el.addEventListener("pointercancel", onCancel, { capture: true });
  el.addEventListener("pointerup", containSynthetic);
  el.addEventListener("scroll", paintIndicator, { passive: true });
  const hasWindowListeners = typeof window !== "undefined" && typeof window.addEventListener === "function";
  const hasDocListeners = typeof document !== "undefined" && typeof document.addEventListener === "function";
  if (hasWindowListeners) {
    window.addEventListener("pointerup", onWindowPointerEnd, { capture: true, passive: true });
    window.addEventListener("pointercancel", onWindowPointerEnd, { capture: true, passive: true });
    window.addEventListener("touchstart", onWindowTouchStart, { capture: true, passive: true });
    window.addEventListener("touchend", onWindowTouchEnd, { capture: true, passive: true });
    window.addEventListener("touchcancel", onWindowTouchEnd, { capture: true, passive: true });
    window.addEventListener("blur", clearAllContacts);
    window.addEventListener("pagehide", clearAllContacts);
  }
  if (hasDocListeners) {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  return () => {
    clearLp();
    clearHold();
    if (indicatorTimer) window.clearTimeout(indicatorTimer);
    hideIndicator();
    el.removeEventListener("scroll", paintIndicator);
    clearBand();
    releaseCapture();
    // The container transform comes off three times over: the machine's reset
    // emits a zero band, then this, then the bare write below. Only the first is
    // reachable today — the other two catch a host/machine desync that nothing
    // currently produces, which is why no test can distinguish them.
    feedVertical({ type: "reset" });
    clearViewportBand();
    ctx.current.setTouchLock = null;
    ctx.current.resetGestures = null;
    ctx.current.viewport = null;
    el.style.touchAction = "";
    el.style.transform = "";
    // A settle may have been holding the page area back when the router let
    // go of the element (docs/pitfall/63). Nothing else would clear it.
    el.style.visibility = "";
    el.removeEventListener("pointerdown", onDown, { capture: true });
    el.removeEventListener("pointermove", onMove, { capture: true });
    el.removeEventListener("pointerup", onUp, { capture: true });
    el.removeEventListener("pointercancel", onCancel, { capture: true });
    el.removeEventListener("pointerup", containSynthetic);
    if (hasWindowListeners) {
      window.removeEventListener("pointerup", onWindowPointerEnd, { capture: true });
      window.removeEventListener("pointercancel", onWindowPointerEnd, { capture: true });
      window.removeEventListener("touchstart", onWindowTouchStart, { capture: true });
      window.removeEventListener("touchend", onWindowTouchEnd, { capture: true });
      window.removeEventListener("touchcancel", onWindowTouchEnd, { capture: true });
      window.removeEventListener("blur", clearAllContacts);
      window.removeEventListener("pagehide", clearAllContacts);
    }
    if (hasDocListeners) {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
}
