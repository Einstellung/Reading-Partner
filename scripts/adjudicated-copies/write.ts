// Planning the records off an AppData directory, and appending them to its
// deletion log. The log is the only file in the directory this changes: a copy
// is deleted by sync, under its own checks, or not at all.

import {
  closeSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DELETED_BOOKS_FILE } from "../../src/platform/app/deleted-books";
import { keptPathOf } from "../../src/platform/app/settled-copies";
import { readBackfillInput } from "./read";
import { planRecords, type RecordPlan, type RecordRequest } from "./record";

export class Refused extends Error {
  constructor(readonly refusals: readonly string[]) {
    super(refusals.join("\n"));
  }
}

export interface TextFile {
  bytes: Buffer;
  text: string;
  mode: number;
}

// A regular file of UTF-8 text, or null when nothing is there. Refuses anything
// else that is there.
export function strictRead(path: string): TextFile | null {
  try {
    const st = lstatSync(path);
    if (!st.isFile()) throw new Refused([`${path} is not a regular file`]);
    const bytes = readFileSync(path);
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return { bytes, text, mode: st.mode & 0o777 };
  } catch (e) {
    if (e instanceof Refused) throw e;
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Refused([`${path} does not read: ${String(e)}`]);
  }
}

function readLog(root: string): TextFile {
  const path = join(root, DELETED_BOOKS_FILE);
  const log = strictRead(path);
  if (log === null) throw new Refused([`${path} is not there`]);
  return log;
}

// The plan takes a file that will not read for one that is not there. That is
// right for a list and not for a decision: absent, each of these passes a check.
function requireReadable(root: string, copies: readonly string[]): void {
  const paths = ["observations/deleted-observations.jsonl", "sync-state.json"];
  for (const copy of copies) {
    const kept = keptPathOf(copy);
    paths.push(copy, `sync-base/${copy}`, ...(kept === null ? [] : [kept]));
  }
  for (const path of paths) {
    if (path.startsWith("/") || path.split("/").includes("..")) {
      throw new Refused([`${path} is not a path inside the directory`]);
    }
    const file = strictRead(join(root, path));
    if (file === null || path !== "sync-state.json") continue;
    try {
      JSON.parse(file.text);
    } catch {
      throw new Refused([`${join(root, path)} does not parse`]);
    }
  }
}

async function planAt(root: string, request: RecordRequest, log: string): Promise<string[]> {
  requireReadable(root, request.copies);
  const plan: RecordPlan = await planRecords(request, readBackfillInput(root), log);
  if (!plan.ok) throw new Refused(plan.refusals);
  return plan.lines;
}

/** The lines that would be appended. Throws Refused; changes nothing. */
export async function planLines(root: string, request: RecordRequest): Promise<string[]> {
  return planAt(root, request, readLog(root).text);
}

// Write a file that was not there, through to the disk. Never over one that
// was, and nothing is left behind when it fails.
export function writeNew(path: string, bytes: Buffer, mode: number): void {
  const fd = openSync(path, "wx", mode);
  try {
    try {
      fchmodSync(fd, mode);
      let at = 0;
      while (at < bytes.length) at += writeSync(fd, bytes, at);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (!readFileSync(path).equals(bytes)) throw new Error(`${path} does not hold what was written to it`);
  } catch (e) {
    unlinkSync(path);
    throw e;
  }
}

// The path given with the moment on the end, and not inside the directory
// however either is spelled.
function backupPath(root: string, given: string, now: number): string {
  const full = resolve(given);
  let dir: string;
  try {
    dir = realpathSync(dirname(full));
  } catch {
    throw new Refused([`the backup's directory ${dirname(full)} is not there`]);
  }
  if (dir === root || dir.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new Refused(["the backup must be outside the AppData directory"]);
  }
  return join(dir, `${basename(full)}.${new Date(now).toISOString().replace(/[:.]/g, "-")}`);
}

export interface AppendOptions {
  backup: string;
  now: number;
  /** Runs when only the last checks and the rename are left. For tests. */
  beforeRename?: () => void;
}

/** Append every record, or throw (Refused, when it is a decision) with the log as it was. */
export async function appendRecords(
  given: string,
  request: RecordRequest,
  options: AppendOptions,
): Promise<{ lines: string[]; backup: string }> {
  const root = realpathSync(given);
  const path = join(root, DELETED_BOOKS_FILE);
  const log = readLog(root);
  const lines = await planAt(root, request, log.text);

  const backup = backupPath(root, options.backup, options.now);
  writeNew(backup, log.bytes, log.mode);

  const unended = log.bytes.length > 0 && log.bytes[log.bytes.length - 1] !== 0x0a;
  const wanted = Buffer.concat([log.bytes, Buffer.from(`${unended ? "\n" : ""}${lines.join("\n")}\n`, "utf8")]);
  // Named as the app names its own (src-tauri/src/atomic_fs.rs): sync carries no such file.
  const temp = join(root, `.${DELETED_BOOKS_FILE}.${process.pid}.${options.now}.tmp`);
  writeNew(temp, wanted, log.mode);
  try {
    options.beforeRename?.();
    const again = await planAt(root, request, log.text);
    if (again.join("\n") !== lines.join("\n")) {
      throw new Refused(["what the records are made from changed while they were being written"]);
    }
    if (!readLog(root).bytes.equals(log.bytes)) {
      throw new Refused(["the deletion log changed while it was being rewritten"]);
    }
    renameSync(temp, path);
  } catch (e) {
    unlinkSync(temp);
    throw e;
  }
  const dir = openSync(root, "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
  return { lines, backup };
}
