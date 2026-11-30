// Which observations each device's last dream read (docs/48).
//
// One file per device under dream-runs/, written by that device alone, so two
// devices that both ran write two files rather than one conflict. Synced: a
// device counts as read whatever any device's last dream was offered, so the
// device the reader picks up next does not run again over the same input.
//
// The list is every candidate the run was offered, not only what it cited. A
// candidate stays one until a standing statement cites it, so each run's list
// holds everything an earlier run on that device read and left uncited, and the
// latest record per device is enough.
//
// Written only after the model has answered: a run cut off on the way (an iOS
// app sent to the background) has read nothing, and the next check offers the
// same input again.

export const DREAM_RUNS_DIR = "dream-runs";

export function dreamRunPath(deviceId: string): string {
  return `${DREAM_RUNS_DIR}/${deviceId}.json`;
}

export interface DreamRunRecord {
  deviceId: string;
  /** When this device last started a dream that got an answer. */
  lastRunAt: number;
  /** The observation ids that dream was offered. */
  read: string[];
}

/**
 * A record, or null for a file that is not one. A record from before the list
 * existed reads as having read nothing: the first device on the new build runs
 * once, and the hash check (run.ts) keeps that run off the model when nothing
 * changed since its own last one.
 */
export function parseDreamRun(text: string): DreamRunRecord | null {
  try {
    const raw = JSON.parse(text) as Partial<DreamRunRecord>;
    if (typeof raw.deviceId !== "string" || typeof raw.lastRunAt !== "number") return null;
    const read = Array.isArray(raw.read) ? raw.read.filter((id) => typeof id === "string") : [];
    return { deviceId: raw.deviceId, lastRunAt: raw.lastRunAt, read };
  } catch {
    return null;
  }
}

/** Every observation id any device's last dream was offered. */
export function readByAnyDevice(records: readonly DreamRunRecord[]): Set<string> {
  const out = new Set<string>();
  for (const r of records) for (const id of r.read) out.add(id);
  return out;
}
