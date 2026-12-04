// When the reading view's page label shows: on every page change, scroll or
// flip it comes up, and it goes away PAGE_LABEL_HOLD_MS after the last one, so
// it never sits on a body line for good. The timers are injected for tests.

export const PAGE_LABEL_HOLD_MS = 1500;

export interface FlashTimers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const realTimers: FlashTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface PageLabelFlash {
  /** A page change, scroll or flip: show now, hide after the hold. */
  poke: () => void;
  dispose: () => void;
}

export function createPageLabelFlash(
  onShown: (shown: boolean) => void,
  holdMs = PAGE_LABEL_HOLD_MS,
  timers: FlashTimers = realTimers,
): PageLabelFlash {
  let shown = false;
  let handle: unknown = null;
  const set = (next: boolean) => {
    if (next === shown) return;
    shown = next;
    onShown(next);
  };
  return {
    poke() {
      set(true);
      if (handle !== null) timers.clear(handle);
      handle = timers.set(() => {
        handle = null;
        set(false);
      }, holdMs);
    },
    dispose() {
      if (handle !== null) timers.clear(handle);
      handle = null;
    },
  };
}
