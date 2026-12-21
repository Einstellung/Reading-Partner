import { LIVE_FRAMES_MAX, LIVE_WEBGL_MAX, OFFSCREEN_UNLOAD_MS, PIXEL_RATIO_MAX } from "../contract";

export function visualHeight(width: number): number {
  return Math.max(240, Math.min(480, Math.round(width * 10 / 16)));
}

export function visualPixelRatio(ratio: number): number {
  return Number.isFinite(ratio) ? Math.max(1, Math.min(PIXEL_RATIO_MAX, ratio)) : 1;
}

interface LiveFrame {
  webgl: boolean;
  mount(): void;
  pause(paused: boolean): void;
  /** Resolves after the iframe actually leaves the page. */
  unmount(): void | Promise<void>;
}

interface Entry extends LiveFrame {
  order: number;
  manual: number;
  visible: boolean;
  removed: boolean;
  state: "idle" | "live" | "stopping";
  cancelGrace?: () => void;
}

interface Reservation {
  webgl: boolean;
  start(): void;
  cancel(): void;
}

/** A waiting precheck lost its slot because the app went to the background. */
export class VisualSlotUnavailable extends Error {
  constructor() {
    super("The app went to the background before a live frame slot was free.");
    this.name = "VisualSlotUnavailable";
  }
}

function scheduleGrace(unload: () => void) {
  const timer = setTimeout(unload, OFFSCREEN_UNLOAD_MS);
  return () => clearTimeout(timer);
}

/** Frames being disposed still occupy their slots until their iframe is gone. */
export function createVisualBudget(schedule = scheduleGrace) {
  const entries = new Set<Entry>();
  const waiting = new Set<Reservation>();
  const reserved = new Set<Reservation>();
  let foreground = true;
  let order = 0;

  function clearGrace(entry: Entry) {
    entry.cancelGrace?.();
    entry.cancelGrace = undefined;
  }

  function stop(entry: Entry) {
    clearGrace(entry);
    if (entry.state !== "live") return;
    entry.state = "stopping";
    const ended = () => {
      entry.state = "idle";
      if (entry.removed) entries.delete(entry);
      reconcile();
    };
    void Promise.resolve(entry.unmount()).then(ended, ended);
  }

  // Retiring entries can outlive unregistration. Retain them until the iframe is gone.
  function reconcile() {
    const ranked = [...entries].filter((entry) => entry.visible || entry.cancelGrace !== undefined).sort((a, b) =>
      Number(b.visible) - Number(a.visible) || b.manual - a.manual || a.order - b.order);
    let total = reserved.size;
    let webgl = [...reserved].filter((slot) => slot.webgl).length;
    const grants = new Set<Reservation>();
    const seats = new Set<Entry>();
    const take = (requestedWebgl: boolean) => {
      if (total >= LIVE_FRAMES_MAX || (requestedWebgl && webgl >= LIVE_WEBGL_MAX)) return false;
      total++;
      webgl += Number(requestedWebgl);
      return true;
    };
    if (foreground) {
      for (const slot of waiting) if (take(slot.webgl)) grants.add(slot);
      for (const entry of ranked) if (take(entry.webgl)) seats.add(entry);
    }
    for (const entry of entries) if (!seats.has(entry)) stop(entry);
    total = reserved.size;
    webgl = [...reserved].filter((slot) => slot.webgl).length;
    for (const entry of entries) {
      if (entry.state === "idle") continue;
      total++;
      webgl += Number(entry.webgl);
    }
    for (const slot of grants) {
      if (!take(slot.webgl)) continue;
      waiting.delete(slot);
      reserved.add(slot);
      slot.start();
    }
    for (const entry of seats) {
      if (entry.state !== "idle" || !entry.visible || !take(entry.webgl)) continue;
      entry.state = "live";
      entry.mount();
    }
  }

  function add(frame: LiveFrame) {
    const entry: Entry = { ...frame, order: order++, manual: 0, state: "idle", visible: false, removed: false };
    entries.add(entry);
    return {
      visible(visible: boolean) {
        if (entry.removed || visible === entry.visible) return;
        entry.visible = visible;
        clearGrace(entry);
        if (entry.state === "live") {
          entry.pause(!visible);
          if (!visible) {
            entry.manual = 0;
            entry.cancelGrace = schedule(() => {
              entry.cancelGrace = undefined;
              reconcile();
            });
          }
        }
        reconcile();
      },
      activate() {
        if (entry.removed) return;
        entry.visible = true;
        clearGrace(entry);
        entry.manual = ++order;
        if (entry.state === "live") entry.pause(false);
        reconcile();
      },
      surrender() {
        if (entry.removed) return;
        entry.visible = false;
        entry.manual = 0;
        stop(entry);
        reconcile();
      },
      dispose() {
        if (entry.removed) return;
        entry.removed = true;
        entry.visible = false;
        clearGrace(entry);
        stop(entry);
        if (entry.state === "idle") entries.delete(entry);
        reconcile();
      },
    };
  }

  function reserve(options: { webgl: boolean; signal?: AbortSignal }): Promise<() => void> {
    const { webgl, signal } = options;
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const release = () => {
        reserved.delete(slot);
        reconcile();
      };
      const slot: Reservation = {
        webgl,
        start() {
          signal?.removeEventListener("abort", slot.cancel);
          resolve(release);
        },
        cancel() {
          waiting.delete(slot);
          signal?.removeEventListener("abort", slot.cancel);
          reject(signal?.aborted ? signal.reason : new VisualSlotUnavailable());
          reconcile();
        },
      };
      signal?.addEventListener("abort", slot.cancel, { once: true });
      waiting.add(slot);
      reconcile();
    });
  }

  return {
    add,
    reserve,
    setForeground(next: boolean) {
      if (next === foreground) return;
      foreground = next;
      if (!next) for (const slot of [...waiting]) slot.cancel();
      reconcile();
    },
  };
}

export const visualBudget = createVisualBudget();

/** Precheck holds this lease until it has disposed of its last test iframe. */
export const reserveVisualPrecheck = visualBudget.reserve;
