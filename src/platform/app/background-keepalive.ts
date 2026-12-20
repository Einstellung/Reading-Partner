// Short-term mobile background keepalive while an AI turn or delegated run is
// active (plugins/background-keepalive).
//
// iOS pairs UIApplication.beginBackgroundTask (~30 s) with iOS 26
// BGContinuedProcessingTask (for user-initiated foreground work). Android uses
// a main-process shortService foreground service. Desktop and plain browsers
// do not freeze on window switches and perform zero IPC calls.

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { platform as osPlatform } from "@tauri-apps/plugin-os";

export interface BackgroundKeepaliveOptions {
  title: string;
  subtitle?: string;
  userInitiated?: boolean;
}

export interface BackgroundKeepaliveLease {
  /** Update the user-visible progress subtitle (throttled). */
  update(subtitle: string): void;
  /** Release this lease. Safe to call more than once. */
  release(): void;
}

export interface KeepaliveStatus {
  active: boolean;
  mode: string;
  bgTaskActive: boolean;
  continuedActive: boolean;
  continuedPending: boolean;
  continuedError?: string;
  remainingSeconds?: number;
  expiredCount: number;
  error?: string;
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export interface BackgroundKeepaliveHost {
  platform: () => string;
  invoke: Invoke;
  now?: () => number;
  updateThrottleMs?: number;
}

export interface BackgroundKeepaliveManager {
  available(): boolean;
  acquire(options: BackgroundKeepaliveOptions): BackgroundKeepaliveLease;
  status(): Promise<KeepaliveStatus>;
  flush(): Promise<void>;
}

const PLUGIN_PREFIX = "plugin:background-keepalive|";
const DEFAULT_UPDATE_THROTTLE_MS = 1000;

const UNSUPPORTED_STATUS: KeepaliveStatus = {
  active: false,
  mode: "unsupported",
  bgTaskActive: false,
  continuedActive: false,
  continuedPending: false,
  expiredCount: 0,
};

const NOOP_LEASE: BackgroundKeepaliveLease = {
  update: () => {},
  release: () => {},
};

interface LeaseEntry {
  title: string;
  subtitle: string;
  userInitiated: boolean;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function normalizeStatus(raw: unknown): KeepaliveStatus {
  if (!raw || typeof raw !== "object") {
    return {
      active: false,
      mode: "error",
      bgTaskActive: false,
      continuedActive: false,
      continuedPending: false,
      expiredCount: 0,
      error: "invalid keepalive status response",
    };
  }
  const s = raw as Record<string, unknown>;
  const out: KeepaliveStatus = {
    active: s.active === true,
    mode: typeof s.mode === "string" ? s.mode : "unknown",
    bgTaskActive: s.bgTaskActive === true,
    continuedActive: s.continuedActive === true,
    continuedPending: s.continuedPending === true,
    expiredCount: typeof s.expiredCount === "number" && Number.isFinite(s.expiredCount) ? s.expiredCount : 0,
  };
  if (typeof s.continuedError === "string") out.continuedError = s.continuedError;
  if (typeof s.remainingSeconds === "number" && Number.isFinite(s.remainingSeconds)) {
    out.remainingSeconds = s.remainingSeconds;
  }
  if (typeof s.error === "string") out.error = s.error;
  return out;
}

export function createBackgroundKeepalive(host: BackgroundKeepaliveHost): BackgroundKeepaliveManager {
  const now = host.now ?? Date.now;
  const throttleMs = host.updateThrottleMs ?? DEFAULT_UPDATE_THROTTLE_MS;
  const leases = new Map<number, LeaseEntry>();
  let nextId = 1;
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  let queue: Promise<void> = Promise.resolve();
  let warned = false;

  const available = (): boolean => {
    try {
      const os = host.platform();
      return os === "ios" || os === "android";
    } catch {
      return false;
    }
  };

  const hasUserInitiated = (): boolean => {
    for (const entry of leases.values()) {
      if (entry.userInitiated) return true;
    }
    return false;
  };

  const enqueue = (command: string, args: Record<string, unknown>): void => {
    queue = queue.then(async () => {
      try {
        await host.invoke(`${PLUGIN_PREFIX}${command}`, args);
      } catch (err) {
        if (!warned) {
          warned = true;
          console.warn(`background keepalive ${command} failed`, err);
        }
      }
    });
  };

  return {
    available,

    acquire(options) {
      if (!available()) return NOOP_LEASE;
      const id = nextId++;
      const hadUserInitiated = hasUserInitiated();
      const entry: LeaseEntry = {
        title: options.title,
        subtitle: options.subtitle ?? "",
        userInitiated: options.userInitiated === true,
      };
      leases.set(id, entry);

      if (leases.size === 1 || (entry.userInitiated && !hadUserInitiated)) {
        lastUpdateAt = now();
        enqueue("begin", {
          title: entry.title,
          ...(entry.subtitle ? { subtitle: entry.subtitle } : {}),
          userInitiated: entry.userInitiated || hadUserInitiated,
        });
      }

      return {
        update(subtitle) {
          const current = leases.get(id);
          if (!current) return;
          current.subtitle = subtitle;
          const at = now();
          if (at - lastUpdateAt < throttleMs) return;
          lastUpdateAt = at;
          enqueue("update", {
            title: current.title,
            ...(subtitle ? { subtitle } : {}),
          });
        },
        release() {
          if (!leases.delete(id)) return;
          if (leases.size === 0) {
            lastUpdateAt = Number.NEGATIVE_INFINITY;
            enqueue("end", {});
          }
        },
      };
    },

    async status() {
      if (!available()) return { ...UNSUPPORTED_STATUS };
      try {
        return normalizeStatus(await host.invoke(`${PLUGIN_PREFIX}status`, {}));
      } catch (err) {
        return {
          active: false,
          mode: "error",
          bgTaskActive: false,
          continuedActive: false,
          continuedPending: false,
          expiredCount: 0,
          error: errorMessage(err),
        };
      }
    },

    flush: () => queue,
  };
}

const defaultKeepalive = createBackgroundKeepalive({
  platform: osPlatform,
  invoke: tauriInvoke,
});

export function backgroundKeepaliveAvailable(): boolean {
  return defaultKeepalive.available();
}

export function acquireBackgroundKeepalive(
  options: BackgroundKeepaliveOptions,
): BackgroundKeepaliveLease {
  return defaultKeepalive.acquire(options);
}

export function backgroundKeepaliveStatus(): Promise<KeepaliveStatus> {
  return defaultKeepalive.status();
}
