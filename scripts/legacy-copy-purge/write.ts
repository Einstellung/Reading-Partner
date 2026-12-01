// Carrying a plan out: the backup, then the purge queue, then the local files.
//
// The queue goes before the local files, the order housekeeper/execute.ts uses:
// a run that dies between the two leaves a local file the next run removes.
// Drive is not touched here; the app's next pass drains the queue.

import { closeSync, fsyncSync, mkdirSync, openSync, realpathSync, renameSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { Refused, writeNew, type TextFile } from "../adjudicated-copies/write";
import { BASE_DIR, planPurge, readInside, STATE_FILE, withoutBytes, type Plan } from "./plan";

/** The state text with the paths appended to the queue, as requestRemotePurge leaves it. */
export function queuedText(plan: Plan): string {
  const { state } = plan;
  const next = plan.rows.filter((r) => !r.queued).map((r) => r.path);
  return JSON.stringify({ ...state, purge: [...state.purge, ...next] }, null, 2);
}

function syncDir(path: string): void {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function makeBackupDir(root: string, given: string, now: number): string {
  let dir: string;
  try {
    dir = realpathSync(given);
  } catch {
    throw new Refused([`the backup directory ${given} is not there`]);
  }
  if (!statSync(dir).isDirectory()) throw new Refused([`${given} is not a directory`]);
  if (dir === root || dir.startsWith(root + sep)) {
    throw new Refused(["the backup directory must be outside the AppData directory"]);
  }
  const at = join(dir, `legacy-copy-purge-${new Date(now).toISOString().replace(/[:.]/g, "-")}`);
  try {
    mkdirSync(at, { mode: 0o700 });
  } catch (e) {
    throw new Refused([`${at} could not be made: ${String(e)}`]);
  }
  return at;
}

// writeNew reads back what it wrote.
function saveTo(dir: string, path: string, file: TextFile): void {
  const at = join(dir, path);
  mkdirSync(dirname(at), { recursive: true, mode: 0o700 });
  writeNew(at, file.bytes, file.mode);
  syncDir(dirname(at));
}

// Everything a plan was made from, in a form two readings can be compared by.
function fingerprint(plan: Plan): string {
  const bytes = (f: TextFile | null) => f && f.bytes.toString("base64");
  return JSON.stringify([
    bytes(plan.stateFile),
    plan.rows.map((r) => ({ ...r, disk: bytes(r.disk), base: bytes(r.base) })),
  ]);
}

export interface PurgeOptions {
  backupDir: string;
  now: number;
  /** Runs when only the last checks and the rename are left. For tests. */
  beforeRename?: () => void;
}

export interface Purged {
  /** Null when there was nothing left to do. */
  backup: string | null;
  queued: string[];
  removed: string[];
  withoutBackup: string[];
}

/** Do what the plan says for every path, or throw (Refused, when it is a decision) having done none of it. */
export async function purgeCopies(given: string, paths: readonly string[], options: PurgeOptions): Promise<Purged> {
  const root = realpathSync(given);
  const plan = await planPurge(root, paths);
  const out: Purged = {
    backup: null,
    queued: plan.rows.filter((r) => !r.queued).map((r) => r.path),
    removed: plan.rows.filter((r) => r.disk !== null).map((r) => r.path),
    withoutBackup: withoutBytes(plan),
  };
  if (out.queued.length === 0 && out.removed.length === 0) return out;

  const backup = makeBackupDir(root, options.backupDir, options.now);
  saveTo(backup, STATE_FILE, plan.stateFile);
  for (const r of plan.rows) {
    if (r.disk) saveTo(join(backup, "disk"), r.path, r.disk);
    if (r.base) saveTo(join(backup, BASE_DIR), r.path, r.base);
  }

  // Named as the app names its own (src-tauri/src/atomic_fs.rs): sync carries no such file.
  const temp = join(root, `.${STATE_FILE}.${process.pid}.${options.now}.tmp`);
  writeNew(temp, Buffer.from(queuedText(plan), "utf8"), plan.stateFile.mode);
  let renamed = false;
  try {
    options.beforeRename?.();
    if (fingerprint(await planPurge(root, paths)) !== fingerprint(plan)) {
      throw new Refused(["what this was planned from changed while it was being carried out"]);
    }
    if (out.queued.length > 0) {
      renameSync(temp, join(root, STATE_FILE));
      renamed = true;
    }
  } finally {
    if (!renamed) unlinkSync(temp);
  }
  syncDir(root);

  const left: string[] = [];
  for (const r of plan.rows) {
    if (r.disk === null) continue;
    try {
      if (!readInside(root, r.path)?.bytes.equals(r.disk.bytes)) throw new Error("it changed");
      unlinkSync(join(root, r.path));
    } catch (e) {
      left.push(`${r.path}: ${String(e)}`);
    }
  }
  syncDir(root);
  if (left.length > 0) {
    const head = `Everything is backed up in ${backup} and queued, but these are still on this disk. Run it again.`;
    throw new Error([head, ...left].join("\n  "));
  }
  return { ...out, backup };
}
