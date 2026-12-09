// Native pointer drag-to-dismiss, rubber-band resistance, and velocity snap math
// for DialogSheetContent. Zero external dependencies, preserving Radix focus trap,
// scroll lock, and BottomSheetLayer placement contracts.
//
// Transforms are written directly to the sheet element without React state
// updates during drag, and a non-passive `touchmove` listener prevents iOS
// WKWebView from hijacking downward pulls into native overscroll
// (docs/pitfall/touch/70, 117, 261).

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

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

interface TouchSession {
  id: number;
  startX: number;
  startY: number;
  onHandle: boolean;
  claimed: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function useSheetDrag(onDismiss: () => void) {
  const sessionRef = useRef<DragSession | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const cleanupTouchRef = useRef<(() => void) | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      cleanupTouchRef.current?.();
      cleanupTouchRef.current = null;
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    },
    [],
  );

  const handleRef = useCallback((node: HTMLDivElement | null) => {
    const sheetEl = node?.parentElement ?? null;
    if (sheetEl === sheetRef.current) return;
    cleanupTouchRef.current?.();
    cleanupTouchRef.current = null;
    sheetRef.current = sheetEl;
    if (!sheetEl) return;

    let touch: TouchSession | null = null;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touch = null;
        return;
      }
      const t = e.touches[0];
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest(INTERACTIVE_SELECTOR)) {
        touch = null;
        return;
      }
      const onHandle = Boolean(targetEl?.closest("[data-sheet-handle]"));
      if (!onHandle && sheetEl.scrollTop > 0) {
        touch = null;
        return;
      }
      touch = {
        id: t.identifier,
        startX: t.clientX,
        startY: t.clientY,
        onHandle,
        claimed: onHandle,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touch) return;
      const t = [...e.touches].find((item) => item.identifier === touch!.id);
      if (!t) return;
      if (touch.claimed) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      const dx = t.clientX - touch.startX;
      const dy = t.clientY - touch.startY;
      if (sheetEl.scrollTop > 0 || dy < -8 || Math.abs(dx) > 10) {
        touch = null;
        return;
      }
      if (dy > 4 && Math.abs(dy) > Math.abs(dx)) {
        touch.claimed = true;
        if (e.cancelable) e.preventDefault();
      }
    };

    const onTouchEnd = () => {
      touch = null;
    };

    sheetEl.addEventListener("touchstart", onTouchStart, { passive: true });
    sheetEl.addEventListener("touchmove", onTouchMove, { passive: false });
    sheetEl.addEventListener("touchend", onTouchEnd, { passive: true });
    sheetEl.addEventListener("touchcancel", onTouchEnd, { passive: true });
    cleanupTouchRef.current = () => {
      sheetEl.removeEventListener("touchstart", onTouchStart);
      sheetEl.removeEventListener("touchmove", onTouchMove);
      sheetEl.removeEventListener("touchend", onTouchEnd);
      sheetEl.removeEventListener("touchcancel", onTouchEnd);
    };
  }, []);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest(INTERACTIVE_SELECTOR)) return;

    const el = e.currentTarget;
    const onHandle = Boolean(targetEl?.closest("[data-sheet-handle]"));
    if (!onHandle && el.scrollTop > 0) return;

    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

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

    el.style.transition = "none";
    el.style.transform = `translate3d(0, ${applySheetResistance(dy)}px, 0)`;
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
      if (!cancel && shouldDismissSheet(finalOffset, s.velocityY, s.sheetHeight)) {
        el.style.transition = "";
        el.style.transform = "";
        onDismiss();
        return;
      }

      // Settle back on the critically damped spring so a bottom-pinned sheet
      // never overshoots off the bottom edge.
      if (prefersReducedMotion()) {
        el.style.transition = "";
        el.style.transform = "";
        return;
      }
      el.style.transition = "transform var(--duration-spring) var(--ease-spring-soft)";
      el.style.transform = "";
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        if (!sessionRef.current) el.style.transition = "";
      }, 560);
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

  return {
    handleRef,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}
