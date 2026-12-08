// The desktop reader's top bar comes and goes (docs/ui/v3-体验重构.md, 沉浸).
// It floats over the page as three capsules, and while the reader is reading
// it is not there at all:
//
// - scrolling down (reading on) puts it away; scrolling up brings it back;
// - with a pointer that can hover, any movement brings it back and stillness
//   puts it away again after IDLE_MS — the way Books and Preview behave;
// - it stays while the pointer is over it, while one of its menus is open, and
//   while focus is inside it; Tab brings it back (the shell's one key handler
//   calls `reveal`, App.tsx), so a keyboard reader can always reach it;
// - away, it is inert (App.tsx), so nothing hidden takes a press.
//
// The rules are a pure step function, tested on their own; the hook binds them
// to the reading pane's scroll and the window's pointer and keys.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export const IDLE_MS = 3000;
// Scroll steps smaller than this are a hand resting on a trackpad, not intent.
export const SCROLL_INTENT_PX = 6;

export type ChromeEvent =
  | { kind: "scroll"; delta: number }
  | { kind: "pointer-move" }
  | { kind: "idle" }
  | { kind: "tab" };

export interface ChromeHold {
  // Pointer over the bar, a menu of the bar open, or focus inside it.
  held: boolean;
  // Idle hiding only where a pointer can hover: on touch there is no movement
  // to bring the bar back with, so it waits for a scroll up instead.
  canHover: boolean;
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
      return true;
  }
}

// `bar` is the header, `pane` the reading pane whose scrolling drives it.
// `enabled` false (no book open, or a conversation over the page) keeps the bar
// shown and listens to nothing.
export function useReaderChrome(
  pane: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  enabled: boolean,
): { shown: boolean; reveal: () => void; onPointerEnter: () => void; onPointerLeave: () => void } {
  const [shown, setShown] = useState(true);
  const over = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hold = useCallback((): ChromeHold => {
    const el = bar.current;
    const menuOpen = !!el?.querySelector('[data-state="open"]');
    const focusInside = !!el && typeof document !== "undefined" && el.contains(document.activeElement);
    const canHover = typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover)").matches;
    return { held: over.current || menuOpen || focusInside, canHover };
  }, [bar]);

  const step = useCallback(
    (event: ChromeEvent) => setShown((s) => nextChromeShown(s, event, hold())),
    [hold],
  );

  const armIdle = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => step({ kind: "idle" }), IDLE_MS);
  }, [step]);

  useEffect(() => {
    if (!enabled) {
      setShown(true);
      return;
    }
    const el = pane.current;
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const target = e.target as HTMLElement | Document | null;
      const node = target instanceof Document ? target.scrollingElement : (target as HTMLElement | null);
      if (!node || typeof node.scrollTop !== "number") return;
      const prev = last.get(node);
      last.set(node, node.scrollTop);
      if (prev === undefined) return;
      step({ kind: "scroll", delta: node.scrollTop - prev });
      // A scroll up brings the bar back with no pointer movement to time it
      // from, so the rest that puts it away again starts here too.
      armIdle();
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
    el?.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    armIdle();
    return () => {
      el?.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("pointermove", onMove);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [enabled, pane, step, armIdle]);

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
    `pointer-events-none absolute inset-x-0 top-0 ${layer} flex h-14 items-center gap-1.5 px-2 sm:gap-2 sm:px-3 ` +
    "transition-[opacity,translate] duration-base ease-standard motion-reduce:transition-none " +
    (shown ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0")
  );
}
