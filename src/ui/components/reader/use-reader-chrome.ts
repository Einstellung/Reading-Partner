// The desktop/iPad reader's top bar comes and goes (docs/ui/1030-动效架构.md).
// It floats over the page as three capsules, and while the reader is reading
// it is not there at all:
//
// - scrolling down (reading on) puts it away; scrolling up brings it back;
// - turning a page on touch/paged views puts it away;
// - on touch and Apple Pencil (outside freehand ink), a stationary tap in the
//   middle 44% of the reading pane toggles the bar while the outer 28% edges
//   keep turning pages;
// - with a pointer that can hover, any movement brings it back and stillness
//   puts it away again after IDLE_MS — the way Books and Preview behave;
// - it stays while the pointer is over it, while one of its menus is open,
//   while focus is inside it, and while a live voice call is active in it;
//   Tab brings it back (the shell's one key handler calls `reveal`, App.tsx),
//   so a keyboard reader can always reach it;
// - away, it is inert (App.tsx), so nothing hidden takes a press.
//
// The rules are a pure step function, tested on their own; the hook binds them
// to the reading pane's scroll, taps and the window's pointer and keys.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export const IDLE_MS = 3000;
// Scroll steps smaller than this are a hand resting on a trackpad, not intent.
export const SCROLL_INTENT_PX = 6;
// Outer page-turn tap bands (matches reading/epub/reader-logic.ts tapZone).
export const EDGE_TURN_FRACTION = 0.28;
export const TAP_SLOP_PX = 10;
export const TAP_MAX_MS = 350;

const INTERACTIVE_SELECTOR =
  'a[href], button, input, textarea, select, [role="button"], [data-annotation-id], [data-mark-id], [data-slot="popover-content"]';

export type ChromeEvent =
  | { kind: "scroll"; delta: number }
  | { kind: "pointer-move" }
  | { kind: "idle" }
  | { kind: "tab" }
  | { kind: "middle-tap" }
  | { kind: "turn" }
  | { kind: "call-live" };

export interface ChromeHold {
  // Pointer over the bar, a menu of the bar open, focus inside it, or a live
  // voice call mounted in it.
  held: boolean;
  // Idle hiding only where a pointer can hover: on touch there is no movement
  // to bring the bar back with, so it waits for a scroll up or middle tap.
  canHover: boolean;
}

export interface ChromeTapCheck {
  pointerType: string;
  dx: number;
  dy: number;
  durationMs: number;
  toolType: string;
  inMiddleZone: boolean;
  hadOverlayAtDown: boolean;
  handledByContent: boolean;
  interactiveTarget: boolean;
}

export function isMiddleTapZone(clientX: number, rect: { left: number; width: number }): boolean {
  if (rect.width <= 0) return false;
  return clientX > rect.left + rect.width * EDGE_TURN_FRACTION && clientX < rect.left + rect.width * (1 - EDGE_TURN_FRACTION);
}

export function shouldTapToggleChrome(check: ChromeTapCheck): boolean {
  if (check.pointerType !== "touch" && check.pointerType !== "pen") return false;
  if (check.pointerType === "pen" && check.toolType === "ink") return false;
  if (Math.hypot(check.dx, check.dy) > TAP_SLOP_PX || check.durationMs >= TAP_MAX_MS) return false;
  if (!check.inMiddleZone || check.hadOverlayAtDown || check.handledByContent || check.interactiveTarget) return false;
  return true;
}

export function nextChromeShown(shown: boolean, event: ChromeEvent, hold: ChromeHold): boolean {
  switch (event.kind) {
    case "scroll":
      if (event.delta <= -SCROLL_INTENT_PX) return true;
      if (event.delta >= SCROLL_INTENT_PX) return hold.held ? shown : false;
      return shown;
    case "pointer-move":
      return hold.canHover ? true : shown;
    case "idle":
      return hold.canHover && !hold.held ? false : shown;
    case "tab":
    case "call-live":
      return true;
    case "middle-tap":
      return shown ? (hold.held ? true : false) : true;
    case "turn":
      return hold.held ? shown : false;
  }
}

export interface ReaderChromeOptions {
  toolType?: string;
  pageIndex?: number | null;
  isOverlayOpen?: () => boolean;
  getContentState?: () => string;
}

const SYNTHETIC_ENGINE_POINTER_UP = Symbol.for("rp.syntheticEnginePointerUp");

function isSyntheticEngineUp(e: Event): boolean {
  return Boolean((e as unknown as Record<symbol, unknown>)[SYNTHETIC_ENGINE_POINTER_UP]);
}

function hasPaneSelection(el: HTMLElement | null): boolean {
  if (!el || typeof window === "undefined") return false;
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed) return false;
  return sel.anchorNode !== null && el.contains(sel.anchorNode);
}

// `bar` is the header, `pane` the reading pane whose scrolling and taps drive it.
// `enabled` false (no book open, or a conversation over the page) keeps the bar
// shown and listens to nothing.
export function useReaderChrome(
  pane: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  enabled: boolean,
  options?: ReaderChromeOptions,
): { shown: boolean; reveal: () => void; onPointerEnter: () => void; onPointerLeave: () => void } {
  const [shown, setShown] = useState(true);
  const over = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const hold = useCallback((): ChromeHold => {
    const el = bar.current;
    const menuOpen = !!el?.querySelector('[data-state="open"]');
    const callLive = !!el?.querySelector('[data-lumen="end"]');
    const focusInside = !!el && typeof document !== "undefined" && el.contains(document.activeElement);
    const canHover = typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover)").matches;
    return { held: over.current || menuOpen || focusInside || callLive, canHover };
  }, [bar]);

  const step = useCallback(
    (event: ChromeEvent) => setShown((s) => nextChromeShown(s, event, hold())),
    [hold],
  );

  const armIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => step({ kind: "idle" }), IDLE_MS);
  }, [step]);

  const prevPageRef = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled) {
      prevPageRef.current = null;
      return;
    }
    const pageIndex = options?.pageIndex ?? null;
    if (prevPageRef.current !== null && pageIndex !== null && pageIndex !== prevPageRef.current) {
      step({ kind: "turn" });
    }
    prevPageRef.current = pageIndex;
  }, [enabled, options?.pageIndex, step]);

  useEffect(() => {
    if (!enabled) {
      setShown(true);
      return;
    }
    const el = pane.current;
    const barEl = bar.current;
    const last = new WeakMap<EventTarget, { top: number; left: number }>();
    const onScroll = (e: Event) => {
      const target = e.target as HTMLElement | Document | null;
      const node = target instanceof Document ? target.scrollingElement : (target as HTMLElement | null);
      if (!node || typeof node.scrollTop !== "number" || typeof node.scrollLeft !== "number") return;
      const prev = last.get(node);
      last.set(node, { top: node.scrollTop, left: node.scrollLeft });
      if (!prev) return;
      const deltaY = node.scrollTop - prev.top;
      const deltaX = node.scrollLeft - prev.left;
      if (Math.abs(deltaY) >= SCROLL_INTENT_PX) {
        step({ kind: "scroll", delta: deltaY });
        // A scroll up brings the bar back with no pointer movement to time it
        // from, so the rest that puts it away again starts here too.
        armIdle();
      } else if (Math.abs(deltaX) >= SCROLL_INTENT_PX) {
        step({ kind: "turn" });
        armIdle();
      }
    };
    // Only a pointer that went somewhere: engines send a move with the same
    // coordinates when the page scrolls under a resting cursor, and that must
    // not undo the scroll's putting the bar away.
    let lastX = Number.NaN;
    let lastY = Number.NaN;
    const onMove = (e: PointerEvent) => {
      const first = Number.isNaN(lastX);
      const moved = Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
      if (!first && moved <= 2) return;
      step({ kind: "pointer-move" });
      armIdle();
    };

    const activePointers = new Map<number, { type: string; primary: boolean }>();
    let down: {
      id: number;
      type: string;
      x: number;
      y: number;
      t: number;
      hadOverlay: boolean;
      interactive: boolean;
      stateSnap: string;
      blockedByMulti: boolean;
    } | null = null;
    let tapTimer: ReturnType<typeof setTimeout> | null = null;

    const clearPointers = (predicate: (info: { type: string; primary: boolean }) => boolean) => {
      for (const [id, info] of activePointers) {
        if (predicate(info)) activePointers.delete(id);
      }
    };

    const resetPointers = () => {
      activePointers.clear();
      down = null;
    };

    const onTouchSync = (e: TouchEvent) => {
      const count = e.touches?.length ?? 0;
      if (count === 0) {
        clearPointers((info) => info.type === "touch");
      } else if (e.type === "touchstart" && count === 1) {
        for (const id of [...activePointers.keys()]) {
          if (id !== down?.id) activePointers.delete(id);
        }
        if (down && (down.type === "touch" || down.type === "pen")) {
          down.blockedByMulti = false;
        }
      } else if (count > 1) {
        down = null;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.isPrimary) {
        if (e.pointerType === "pen") {
          activePointers.clear();
        } else {
          clearPointers((info) => info.primary);
        }
      }
      activePointers.set(e.pointerId, { type: e.pointerType, primary: e.isPrimary });
      if (!e.isPrimary || (e.pointerType !== "touch" && e.pointerType !== "pen")) {
        down = null;
        return;
      }
      const blockedByMulti = activePointers.size > 1;
      const path = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
      const interactive = path.some(
        (n) => typeof Element !== "undefined" && n instanceof Element && n.matches(INTERACTIVE_SELECTOR),
      );
      const hadOverlay = Boolean(optionsRef.current?.isOverlayOpen?.()) || hasPaneSelection(el);
      const stateSnap = optionsRef.current?.getContentState?.() ?? "";
      down = {
        id: e.pointerId,
        type: e.pointerType,
        x: e.clientX,
        y: e.clientY,
        t: e.timeStamp || performance.now(),
        hadOverlay,
        interactive,
        stateSnap,
        blockedByMulti,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (down && down.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) {
        down = null;
      }
    };

    const onWindowPointerEnd = (e: PointerEvent) => {
      if (isSyntheticEngineUp(e)) return;
      activePointers.delete(e.pointerId);
      if (e.type === "pointercancel" && down?.id === e.pointerId) {
        down = null;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isSyntheticEngineUp(e)) return;
      activePointers.delete(e.pointerId);
      if (!down || down.id !== e.pointerId || !el) return;
      const d = down;
      down = null;
      if (d.blockedByMulti) return;
      const now = e.timeStamp || performance.now();
      const ok = shouldTapToggleChrome({
        pointerType: d.type,
        dx: e.clientX - d.x,
        dy: e.clientY - d.y,
        durationMs: now - d.t,
        toolType: optionsRef.current?.toolType ?? "none",
        inMiddleZone: isMiddleTapZone(e.clientX, el.getBoundingClientRect()),
        hadOverlayAtDown: d.hadOverlay,
        handledByContent: false,
        interactiveTarget: d.interactive,
      });
      if (!ok) return;
      if (tapTimer) clearTimeout(tapTimer);
      tapTimer = setTimeout(() => {
        tapTimer = null;
        const handledByContent =
          (optionsRef.current?.getContentState?.() ?? "") !== d.stateSnap || hasPaneSelection(el);
        if (!handledByContent) {
          step({ kind: "middle-tap" });
          armIdle();
        }
      }, 0);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") resetPointers();
    };

    const callObserver =
      barEl && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            if (barEl.querySelector('[data-lumen="end"]')) step({ kind: "call-live" });
          })
        : null;
    if (barEl && callObserver) {
      callObserver.observe(barEl, { childList: true, subtree: true });
      if (barEl.querySelector('[data-lumen="end"]')) step({ kind: "call-live" });
    }

    el?.addEventListener("scroll", onScroll, { capture: true, passive: true });
    el?.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    el?.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
    el?.addEventListener("pointerup", onPointerUp, { capture: true, passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onWindowPointerEnd, { capture: true, passive: true });
    window.addEventListener("pointercancel", onWindowPointerEnd, { capture: true, passive: true });
    window.addEventListener("touchstart", onTouchSync, { capture: true, passive: true });
    window.addEventListener("touchend", onTouchSync, { capture: true, passive: true });
    window.addEventListener("touchcancel", onTouchSync, { capture: true, passive: true });
    window.addEventListener("blur", resetPointers);
    window.addEventListener("pagehide", resetPointers);
    document.addEventListener("visibilitychange", onVisibilityChange);
    armIdle();
    return () => {
      callObserver?.disconnect();
      el?.removeEventListener("scroll", onScroll, { capture: true });
      el?.removeEventListener("pointerdown", onPointerDown, { capture: true });
      el?.removeEventListener("pointermove", onPointerMove, { capture: true });
      el?.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onWindowPointerEnd, { capture: true });
      window.removeEventListener("pointercancel", onWindowPointerEnd, { capture: true });
      window.removeEventListener("touchstart", onTouchSync, { capture: true });
      window.removeEventListener("touchend", onTouchSync, { capture: true });
      window.removeEventListener("touchcancel", onTouchSync, { capture: true });
      window.removeEventListener("blur", resetPointers);
      window.removeEventListener("pagehide", resetPointers);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (tapTimer) clearTimeout(tapTimer);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [enabled, pane, bar, step, armIdle]);

  const reveal = useCallback(() => {
    step({ kind: "tab" });
    armIdle();
  }, [step, armIdle]);

  return {
    shown: enabled ? shown : true,
    reveal,
    onPointerEnter: () => {
      over.current = true;
      setShown(true);
    },
    onPointerLeave: () => {
      over.current = false;
      armIdle();
    },
  };
}

// The header's classes: an overlay band at the top of the reading pane that
// passes presses through between its capsules (the capsules take them back),
// faded and lifted away while hidden.
// `layer`: the bar's stacking, z-10 over the page. Over a lesson (App's
// chat-main) the shell raises it above the cover, as the reader's way back to
// the book and its pens; the shell owns that scale.
export function readerChromeClass(shown: boolean, layer = "z-10"): string {
  return (
    `pointer-events-none absolute inset-x-0 top-safe ${layer} flex h-14 items-center gap-1.5 pl-safe-2 pr-safe-2 sm:gap-2 sm:pl-safe-3 sm:pr-safe-3 ` +
    "transition-[opacity,translate] duration-base ease-standard motion-reduce:transition-none " +
    (shown ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0 [&_*]:pointer-events-none!")
  );
}
