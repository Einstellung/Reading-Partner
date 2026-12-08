// Native pointer drag-to-dismiss, rubber-band resistance, and velocity snap math
// for DialogSheetContent. Zero external dependencies, preserving Radix focus trap,
// scroll lock, and BottomSheetLayer placement contracts.

import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

const INTERACTIVE_SELECTOR = "input, textarea, select, [role='slider']";

/** 1:1 tracking downward; damped rubber-band curve when pulling upward past top. */
export function applySheetResistance(deltaY: number): number {
  if (deltaY >= 0) return deltaY;
  return -Math.min(28, Math.pow(-deltaY, 0.72) * 0.45);
}

/** Dismiss on generous travel (>35% height, capped at 140px) or crisp downward flick. */
export function shouldDismissSheet(offsetY: number, velocityY: number, sheetHeight: number): boolean {
  const safeHeight = sheetHeight > 0 ? sheetHeight : 360;
  return offsetY > Math.min(safeHeight * 0.35, 140) || (velocityY > 0.55 && offsetY > 24);
}

interface DragSession {
  pointerId: number;
  startX: number;
  startY: number;
  lastY: number;
  lastAt: number;
  velocityY: number;
  active: boolean;
  onHandle: boolean;
  sheetHeight: number;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function useSheetDrag(onDismiss: () => void) {
  const [offsetY, setOffsetY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const sessionRef = useRef<DragSession | null>(null);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest(INTERACTIVE_SELECTOR)) return;

    const el = e.currentTarget;
    const onHandle = Boolean(targetEl?.closest("[data-sheet-handle]"));
    if (!onHandle && el.scrollTop > 0) return;

    const now = performance.now();
    sessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      lastAt: now,
      velocityY: 0,
      active: false,
      onHandle,
      sheetHeight: el.offsetHeight || 360,
    };
  }, []);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const s = sessionRef.current;
    if (!s || s.pointerId !== e.pointerId) return;

    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    const el = e.currentTarget;

    if (!s.active) {
      if (s.onHandle) {
        if (Math.abs(dy) < 4) return;
      } else {
        if (el.scrollTop > 0) {
          sessionRef.current = null;
          return;
        }
        if (dy <= 6 || Math.abs(dy) <= Math.abs(dx)) {
          if (Math.abs(dx) > 10 || dy < -8) sessionRef.current = null;
          return;
        }
      }
      s.active = true;
      setDragging(true);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore browsers/sandboxes that reject pointer capture on synthetic events.
      }
    }

    const now = performance.now();
    const dt = Math.max(1, now - s.lastAt);
    const instantV = (e.clientY - s.lastY) / dt;
    s.velocityY = s.velocityY * 0.4 + instantV * 0.6;
    s.lastY = e.clientY;
    s.lastAt = now;

    setOffsetY(applySheetResistance(dy));
  }, []);

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancel: boolean) => {
      const s = sessionRef.current;
      if (!s || s.pointerId !== e.pointerId) return;
      sessionRef.current = null;

      if (!s.active) return;
      const el = e.currentTarget;
      try {
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release failures.
      }

      const finalOffset = applySheetResistance(e.clientY - s.startY);
      setDragging(false);
      setOffsetY(0);

      if (!cancel && shouldDismissSheet(finalOffset, s.velocityY, s.sheetHeight)) {
        onDismiss();
      }
    },
    [onDismiss],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag],
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag],
  );

  // A released sheet settles back on the critically damped spring: the main
  // one overshoots, and a sheet pinned to the bottom edge that overshoots its
  // rest position lifts off the edge for a frame or two.
  const style: CSSProperties = {
    transform: offsetY !== 0 ? `translate3d(0, ${offsetY}px, 0)` : undefined,
    transition:
      dragging || prefersReducedMotion()
        ? "none"
        : "transform var(--duration-spring) var(--ease-spring-soft)",
  };

  return {
    offsetY,
    dragging,
    style,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}
