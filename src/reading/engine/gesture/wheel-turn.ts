// Trackpad and mouse-wheel page turning for paged (horizontal flip) mode.
//
// In vertical mode the browser scrolls the column natively and this listener
// does nothing. In paged mode at fit-page (not zoomed in), the pages live on a
// horizontal strip with no vertical overflow, so a desktop wheel or trackpad
// swipe up/down would otherwise do nothing at all and a sideways swipe would
// bounce back on settleFlip unless dragged past half the screen.
//
// Both vertical and horizontal wheel deltas turn one page along the dominant
// axis. Trackpad inertia (continuous decaying events every 8-16ms after fingers
// lift) is absorbed so one flick turns exactly one page, while discrete mouse
// wheel clicks (> MOMENTUM_GAP_MS apart), direction reversals, or a new rising
// flick after COOLDOWN_MS turn again immediately.

import { wheelDeltaPixels } from "../../../platform/app/wheel";
import { isZoomWheel } from "./wheel-zoom";

// Accumulated pixel delta required to commit one page turn. Smaller than a
// single mouse notch (~53-100px) so one notch turns once immediately, and large
// enough that trackpad jitter never accidentally flips.
export const WHEEL_TURN_THRESHOLD_PX = 45;

// Idle gap after which a partial accumulation is dropped.
export const WHEEL_TURN_IDLE_MS = 160;

// Maximum gap between events belonging to the same macOS trackpad momentum
// tail (trackpad momentum fires every ~8-16ms). A longer gap means the gesture
// ended, so the next discrete mouse click turns immediately.
export const WHEEL_TURN_MOMENTUM_GAP_MS = 120;

// Minimum time after a turn before a new rising velocity spike within an
// uninterrupted stream can unlock and trigger another turn.
export const WHEEL_TURN_COOLDOWN_MS = 350;

export type WheelTurnDirection = "prev" | "next" | "none";

export type WheelTurnState =
  | { phase: "idle"; acc: number; at: number }
  | { phase: "locked"; dir: 1 | -1; turnedAt: number; lastAt: number; lastAbs: number };

export const IDLE_WHEEL_TURN: WheelTurnState = { phase: "idle", acc: 0, at: 0 };

export interface WheelTurnEvent {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  time: number;
}

/** Dominant signed wheel delta in pixels (vertical or horizontal). */
export function wheelTurnDelta(deltaX: number, deltaY: number, deltaMode: number): number {
  const dx = wheelDeltaPixels(deltaX, deltaMode);
  const dy = wheelDeltaPixels(deltaY, deltaMode);
  const absX = Number.isFinite(dx) ? Math.abs(dx) : 0;
  const absY = Number.isFinite(dy) ? Math.abs(dy) : 0;
  if (absX === 0 && absY === 0) return 0;
  return absX > absY ? dx : dy;
}

/** Fold one wheel event into the turn state machine. Pure and DOM-free. */
export function foldWheelTurn(
  state: WheelTurnState,
  ev: WheelTurnEvent,
): { state: WheelTurnState; turn: WheelTurnDirection } {
  const delta = wheelTurnDelta(ev.deltaX, ev.deltaY, ev.deltaMode);
  if (delta === 0) return { state, turn: "none" };
  const dir: 1 | -1 = delta > 0 ? 1 : -1;
  const abs = Math.abs(delta);

  let current = state;
  if (current.phase === "locked") {
    const gap = ev.time - current.lastAt;
    const ended = gap > WHEEL_TURN_MOMENTUM_GAP_MS;
    const reversed = dir !== current.dir;
    const freshFlick =
      ev.time - current.turnedAt >= WHEEL_TURN_COOLDOWN_MS && abs > current.lastAbs * 1.5 + 8;
    if (!ended && !reversed && !freshFlick) {
      return {
        state: { ...current, lastAt: ev.time, lastAbs: abs },
        turn: "none",
      };
    }
    current = { phase: "idle", acc: 0, at: ev.time };
  }

  const stale = ev.time - current.at > WHEEL_TURN_IDLE_MS;
  const flipped = current.acc !== 0 && Math.sign(current.acc) !== dir;
  const base = stale || flipped ? 0 : current.acc;
  const nextAcc = base + delta;

  if (Math.abs(nextAcc) >= WHEEL_TURN_THRESHOLD_PX) {
    const turnDir: 1 | -1 = nextAcc > 0 ? 1 : -1;
    return {
      state: {
        phase: "locked",
        dir: turnDir,
        turnedAt: ev.time,
        lastAt: ev.time,
        lastAbs: abs,
      },
      turn: turnDir > 0 ? "next" : "prev",
    };
  }

  return {
    state: { phase: "idle", acc: nextAcc, at: ev.time },
    turn: "none",
  };
}

export interface WheelTurnTarget {
  isPaged: () => boolean;
  isZoomedIn: () => boolean;
  turn: (direction: "prev" | "next") => void;
}

export interface WheelTurnHost {
  now: () => number;
}

const DOM_HOST: WheelTurnHost = {
  now: () => performance.now(),
};

/**
 * Attach trackpad/wheel page turning to a reader's scroll container.
 * Inert in vertical mode, while zoomed in, or on ctrl/meta+wheel zoom gestures.
 */
export function attachWheelTurn(
  container: HTMLElement,
  target: WheelTurnTarget,
  host: WheelTurnHost = DOM_HOST,
): () => void {
  let state: WheelTurnState = IDLE_WHEEL_TURN;

  const onWheel = (e: WheelEvent) => {
    if (isZoomWheel(e)) return;
    if (!target.isPaged() || target.isZoomedIn()) {
      state = IDLE_WHEEL_TURN;
      return;
    }
    e.preventDefault();
    const result = foldWheelTurn(state, {
      deltaX: e.deltaX,
      deltaY: e.deltaY,
      deltaMode: e.deltaMode,
      time: host.now(),
    });
    state = result.state;
    if (result.turn !== "none") target.turn(result.turn);
  };

  container.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    container.removeEventListener("wheel", onWheel);
  };
}
