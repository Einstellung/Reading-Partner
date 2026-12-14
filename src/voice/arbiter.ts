// Device-wide audio channel arbitration (docs/companion/1036).
//
// Coordinates mutually exclusive microphone and speaker access across
// hold-to-talk dictation, full-duplex voice calls, and Radio Station playback.
// Pure TypeScript with zero imports so capability and domain callers share one
// singleton without layering cycles.

export type VoiceChannelMode = "idle" | "dictation" | "playback" | "duplex";
export type ActiveVoiceMode = Exclude<VoiceChannelMode, "idle">;
export type VoiceLeaseOwner = "dictation" | "call" | "radio";

export interface VoiceChannelState {
  readonly owner: VoiceLeaseOwner;
  readonly mode: ActiveVoiceMode;
}

export interface VoiceLease {
  readonly id: string;
  readonly owner: VoiceLeaseOwner;
  readonly mode: ActiveVoiceMode;
  readonly active: boolean;
  upgrade(mode: ActiveVoiceMode): Promise<void>;
  release(): Promise<void>;
}

export interface AcquireVoiceRequest {
  owner: VoiceLeaseOwner;
  mode: ActiveVoiceMode;
  onPreempt?: () => Promise<void> | void;
}

export interface VoiceArbiter {
  current(): VoiceChannelState | null;
  isOwnerActive(owner: VoiceLeaseOwner): boolean;
  isCallHeld(): boolean;
  holdCall(): () => void;
  acquire(req: AcquireVoiceRequest): Promise<VoiceLease | null>;
  subscribe(fn: () => void): () => void;
  reset(): void;
}

interface ActiveEntry {
  id: string;
  owner: VoiceLeaseOwner;
  mode: ActiveVoiceMode;
  alive: boolean;
  onPreempt?: () => Promise<void> | void;
}

export function createVoiceArbiter(): VoiceArbiter {
  let active: ActiveEntry | null = null;
  let nextId = 0;
  let epoch = 0;
  const pendingCalls = new Set<object>();
  const manualCallHolds = new Set<object>();
  const listeners = new Set<() => void>();
  let tail: Promise<void> = Promise.resolve();

  function notify(): void {
    for (const fn of [...listeners]) fn();
  }

  function isCallHeld(): boolean {
    return (
      manualCallHolds.size > 0 ||
      pendingCalls.size > 0 ||
      active?.owner === "call"
    );
  }

  function isOwnerActive(owner: VoiceLeaseOwner): boolean {
    return owner === "call" ? isCallHeld() : active?.owner === owner;
  }

  function current(): VoiceChannelState | null {
    if (active) {
      return { owner: active.owner, mode: active.mode };
    }
    if (isCallHeld()) {
      return { owner: "call", mode: "duplex" };
    }
    return null;
  }

  function canPreempt(
    currentOwner: VoiceLeaseOwner,
    incomingOwner: VoiceLeaseOwner,
  ): boolean {
    if (currentOwner === "call") return incomingOwner === "call";
    if (currentOwner === "dictation") return incomingOwner !== "radio";
    return true;
  }

  function holdCall(): () => void {
    const token = {};
    manualCallHolds.add(token);
    notify();
    return () => {
      if (manualCallHolds.delete(token)) notify();
    };
  }

  function acquire(req: AcquireVoiceRequest): Promise<VoiceLease | null> {
    // Reject non-call requests immediately while a call is already pending or
    // manually held so they never queue behind a call transition.
    if (req.owner !== "call" && (pendingCalls.size > 0 || manualCallHolds.size > 0)) {
      return Promise.resolve(null);
    }

    // Synchronous claim for calls: a hold bar unmounting in the same tick
    // sees isCallHeld() === true before the async preemption completes.
    const pendingToken = req.owner === "call" ? {} : null;
    if (pendingToken) {
      pendingCalls.add(pendingToken);
      notify();
    }

    const transition = async (): Promise<VoiceLease | null> => {
      const startEpoch = epoch;
      try {
        if (manualCallHolds.size > 0 && req.owner !== "call") {
          return null;
        }
        if (active && !canPreempt(active.owner, req.owner)) {
          return null;
        }
        if (active) {
          const prev = active;
          active = null;
          prev.alive = false;
          notify();
          try {
            await prev.onPreempt?.();
          } catch {
            // Preemption failure must not wedge the channel for the incoming owner.
          }
        }
        if (epoch !== startEpoch) {
          return null;
        }
        if (manualCallHolds.size > 0 && req.owner !== "call") {
          return null;
        }

        const id = `lease-${++nextId}`;
        const entry: ActiveEntry = {
          id,
          owner: req.owner,
          mode: req.mode,
          alive: true,
          onPreempt: req.onPreempt,
        };
        active = entry;
        if (pendingToken) pendingCalls.delete(pendingToken);
        notify();

        return {
          get id() {
            return entry.id;
          },
          get owner() {
            return entry.owner;
          },
          get mode() {
            return entry.mode;
          },
          get active() {
            return entry.alive;
          },
          async upgrade(mode: ActiveVoiceMode): Promise<void> {
            if (!entry.alive || entry.mode === mode) return;
            entry.mode = mode;
            notify();
          },
          release(): Promise<void> {
            if (!entry.alive) return Promise.resolve();
            entry.alive = false;
            if (active === entry) {
              active = null;
            }
            notify();
            return Promise.resolve();
          },
        };
      } finally {
        if (pendingToken && pendingCalls.delete(pendingToken)) {
          notify();
        }
      }
    };

    const run = tail.then(transition, transition);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function reset(): void {
    epoch += 1;
    if (active) {
      active.alive = false;
      active = null;
    }
    pendingCalls.clear();
    manualCallHolds.clear();
    notify();
  }

  return {
    current,
    isOwnerActive,
    isCallHeld,
    holdCall,
    acquire,
    subscribe,
    reset,
  };
}

export const voiceArbiter: VoiceArbiter = createVoiceArbiter();

export function resetVoiceArbiter(): void {
  voiceArbiter.reset();
}
