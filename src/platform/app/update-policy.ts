// When the desktop app looks for a new version and what it does with one
// (docs/76). The host calls are in updater.ts; this file is the schedule and
// the state, with the host and the clock passed in so it can be tested.
//
// The desktop app is resident — it starts with the machine and closes to the
// tray — so a check at launch alone would leave most machines on whatever
// version they booted with. It checks at start and then every hour. A newer
// version is only announced ("available"); nothing is fetched until the user
// picks Update. Then it downloads, reporting progress, and installs and
// relaunches on its own as soon as the download is in, because the app goes
// away while it installs either way.
//
// A failed check is logged and forgotten; the next scheduled check is the
// retry. A failed download or install goes back to "available" with the
// error named, so the user can try again.

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

// What a download reports, in the updater plugin's three steps. `total` is
// null when the server sent no length.
export type DownloadEvent =
  | { kind: "started"; total: number | null }
  | { kind: "progress"; bytes: number }
  | { kind: "finished" };

// A version the host has found and can fetch. `close` releases the host-side
// handle of one that is not going to be used.
export interface FoundUpdate {
  version: string;
  download(onEvent: (event: DownloadEvent) => void): Promise<void>;
  install(): Promise<void>;
  close(): Promise<void>;
}

export interface UpdateHost {
  // Null when the running version is the newest.
  check(): Promise<FoundUpdate | null>;
  relaunch(): Promise<void>;
}

export interface UpdateClock {
  // Run `fn` every `ms`; returns the function that stops it.
  every(fn: () => void, ms: number): () => void;
}

export type UpdateError = "download" | "install";

// What the UI shows. `available` is a newer version found and not fetched
// (with the error of the last try, if it failed); `downloading` is the user
// having picked Update; `installing` follows on its own and ends in a relaunch.
export type UpdateState =
  | { kind: "none" }
  | { kind: "available"; version: string; error?: UpdateError }
  | { kind: "downloading"; version: string; received: number; total: number | null }
  | { kind: "installing"; version: string };

export interface UpdateRunner {
  start(): void;
  stop(): void;
  // One check. Exposed for tests; start() schedules it.
  checkNow(): Promise<void>;
  // Download the available version, install it and relaunch into it.
  updateNow(): Promise<void>;
  snapshot(): UpdateState;
  subscribe(listener: () => void): () => void;
}

const NONE: UpdateState = { kind: "none" };
const MB = 1024 * 1024;

/** Whole percent of a download, or null when its size is unknown. */
export function downloadPercent(received: number, total: number | null): number | null {
  if (!total || total <= 0) return null;
  return Math.min(100, Math.floor((received / total) * 100));
}

/** Bytes as megabytes with one decimal, for "6.8 MB of 15.1 MB". */
export function megabytes(bytes: number): string {
  return (bytes / MB).toFixed(1);
}

// Whether a step of the download is worth a render: a new whole percent, or
// with no size known, a new tenth of a megabyte. A chunk is a few kilobytes,
// and a listener per chunk would redraw the pill thousands of times.
function visibleStep(before: number, after: number, total: number | null): boolean {
  const percent = downloadPercent(after, total);
  if (percent !== null) return percent !== downloadPercent(before, total);
  return Math.floor(after / (MB / 10)) !== Math.floor(before / (MB / 10));
}

export function createUpdateRunner(
  host: UpdateHost,
  clock: UpdateClock,
  log: (message: string, error: unknown) => void = (m, e) => console.warn(m, e),
): UpdateRunner {
  let state: UpdateState = NONE;
  let held: FoundUpdate | null = null;
  let checking = false;
  let cancel: (() => void) | null = null;
  const listeners = new Set<() => void>();

  // A function rather than a field read, so the checks below are not narrowed
  // away by the one made before the await they have to see past.
  const busy = (): boolean => state.kind === "downloading" || state.kind === "installing";

  function set(next: UpdateState): void {
    state = next;
    for (const l of listeners) l();
  }

  async function discard(update: FoundUpdate): Promise<void> {
    try {
      await update.close();
    } catch {
      // The handle goes when the process does.
    }
  }

  async function checkNow(): Promise<void> {
    // Once Update has been picked, the version in hand is the one going in.
    if (checking || busy()) return;
    checking = true;
    try {
      const found = await host.check();
      if (busy()) {
        if (found) await discard(found);
        return;
      }
      if (!found) return;
      if (held && held.version === found.version) {
        await discard(found);
        return;
      }
      const previous = held;
      held = found;
      set({ kind: "available", version: found.version });
      if (previous) await discard(previous);
    } catch (e) {
      log("update check failed", e);
    } finally {
      checking = false;
    }
  }

  async function updateNow(): Promise<void> {
    if (state.kind !== "available" || busy()) return;
    const version = state.version;
    let received = 0;
    let total: number | null = null;
    set({ kind: "downloading", version, received, total });
    let step: UpdateError = "download";
    try {
      // A failed try dropped its handle; a fresh check brings a new one.
      let update = held;
      if (!update) {
        update = await host.check();
        if (!update) {
          set(NONE);
          return;
        }
        held = update;
      }
      const current = update;
      await current.download((event) => {
        if (event.kind === "started") {
          total = event.total;
          set({ kind: "downloading", version: current.version, received, total });
        } else if (event.kind === "progress") {
          const before = received;
          received += event.bytes;
          if (visibleStep(before, received, total)) {
            set({ kind: "downloading", version: current.version, received, total });
          }
        }
      });
      step = "install";
      set({ kind: "installing", version: current.version });
      // On Windows install() hands over to the installer and the app exits
      // here; macOS replaces the bundle in place and needs the relaunch.
      await current.install();
      await host.relaunch();
    } catch (e) {
      // A dropped connection or a refused admin password lands here. The
      // plugin's handles may be spent, so the next try starts from a check.
      log(`update ${step} failed`, e);
      const spent = held;
      held = null;
      if (spent) await discard(spent);
      set({ kind: "available", version, error: step });
    }
  }

  return {
    start() {
      if (cancel) return;
      cancel = clock.every(() => void checkNow(), UPDATE_CHECK_INTERVAL_MS);
      void checkNow();
    },
    stop() {
      cancel?.();
      cancel = null;
    },
    checkNow,
    updateNow,
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
