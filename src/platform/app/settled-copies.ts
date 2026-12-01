// The deletion of a conflict copy that was settled into its file (docs/59 §6).
//
// Sync parks the losing version of a file two devices both wrote over beside it
// (platform/sync/merge, conflictCopyPath). Once its content has been folded back
// into the file the copy is finished, and a file-level delete does not travel
// (pitfall 208): the copy would stay in the remote and on every other device. So
// the settling is written down as one line in the deletion log, beside the other
// deletions (deleted-books.ts).
//
//   {"kind":"conflict-copy","id":"<copy path>","op":"delete","at":"<ISO>",
//    "hash":"<content hash of the parked bytes>",
//    "into":{"hash":"<content hash of the file that was written>","mark":"<a line it carries>"},
//    "after":{"hash":"<content hash of the file it replaced>","marks":["<…>"]}}
//
// A line authorises nothing by itself. It names one copy by path and bytes, and
// says how to recognise a file that holds what those bytes said; a device acts
// on it only over a file it can recognise (isSettledInto here, and the remote
// half of the question in platform/sync/settled-copies.ts). That is what lets
// the line and the file reach another device in either order, and what stops it
// from speaking for a different conflict of the same file.
//
// How a file is recognised:
//   into.hash   it is the very file that was written.
//   into.mark   it carries a line the settling put there and later edits keep,
//               an observation's `resolvedBy:`. Opaque here: whoever settles a
//               copy decides whether its kind of file can carry one.
//   after       the same two, of the file the settling started from. A later
//               settling of the same file replaces the mark, and what it wrote
//               holds what the earlier one wrote, so its line vouches for the
//               earlier one's copy as well.
//
// Older builds skip a kind they do not know and keep its line (deleted-books.ts),
// so a device on one ignores these and passes them on.

import { appendToDeletionLog, tombstoneAt } from "./deleted-books";

/** The kind a settled copy's line carries in the deletion log. */
const CONFLICT_COPY_KIND = "conflict-copy";

export interface SettledCopy {
  /** The copy's path: `<stem>.conflict-<digest><ext>`. */
  copy: string;
  /** Content hash of the parked bytes. A copy with other bytes is another copy. */
  hash: string;
  /** What a file holding them looks like. */
  into: { hash: string; mark?: string };
  /** What the file that was replaced looked like. */
  after: { hash: string; marks: string[] };
  /** When it was settled. Shown to a person; nothing is decided by it. */
  at: string;
}

const COPY = /^(.+)\.conflict-[0-9a-f]+(\.[^./]+)$/;
const HASH = /^[0-9a-f]{32}$/;

/** The file a conflict copy was parked beside, or null when the name is not a copy's. */
export function keptPathOf(copy: string): string | null {
  const m = COPY.exec(copy);
  if (!m) return null;
  const kept = `${m[1]}${m[2]}`;
  return COPY.test(kept) ? null : kept;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isHash = (value: unknown): value is string => typeof value === "string" && HASH.test(value);

// A mark is one whole line of the file; an empty one would be found in any.
const isMark = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && !value.includes("\n");

// One line, or null for anything else. A line missing any part of what it binds
// to is not a deletion.
function parseLine(line: string): SettledCopy | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.kind !== CONFLICT_COPY_KIND || value.op !== "delete") return null;
  const { id, hash, into, after } = value;
  if (typeof id !== "string" || keptPathOf(id) === null || !isHash(hash)) return null;
  if (!isRecord(into) || !isHash(into.hash)) return null;
  if (into.mark !== undefined && !isMark(into.mark)) return null;
  if (!isRecord(after) || !isHash(after.hash)) return null;
  if (!Array.isArray(after.marks) || !after.marks.every(isMark)) return null;
  return {
    copy: id,
    hash,
    into: { hash: into.hash, ...(into.mark === undefined ? {} : { mark: into.mark }) },
    after: { hash: after.hash, marks: after.marks },
    at: typeof value.at === "string" ? value.at : "",
  };
}

/** Every settled copy the deletion log carries, in file order. */
export function parseSettledCopies(text: string): SettledCopy[] {
  const out: SettledCopy[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.includes(CONFLICT_COPY_KIND)) continue;
    const record = parseLine(raw.trim());
    if (record) out.push(record);
  }
  return out;
}

/** One line, keys in a fixed order so the same settling is written as the same bytes. */
export function settledCopyLine(r: SettledCopy): string {
  return JSON.stringify({
    kind: CONFLICT_COPY_KIND,
    id: r.copy,
    op: "delete",
    at: r.at,
    hash: r.hash,
    into: { hash: r.into.hash, ...(r.into.mark === undefined ? {} : { mark: r.into.mark }) },
    after: { hash: r.after.hash, marks: r.after.marks },
  });
}

/** Whether the log names a copy with these bytes at this path at all. */
export function isNamed(records: readonly SettledCopy[], copy: string, hash: string): boolean {
  return records.some((r) => r.copy === copy && r.hash === hash);
}

/**
 * Whether `kept` (the file beside the copy, as it reads now) holds what a copy
 * with these bytes said, going by the log. False when no line names the copy at
 * this hash, and when lines do but the file is none of the ones they describe.
 */
export function isSettledInto(
  records: readonly SettledCopy[],
  copy: string,
  hash: string,
  kept: { hash: string; text: string },
): boolean {
  const path = keptPathOf(copy);
  const named = records.filter((r) => r.copy === copy && r.hash === hash);
  if (path === null || named.length === 0) return false;

  // Every file known to hold the copy: what its own settlings wrote, and then
  // what any later settling that started from one of those wrote.
  const hashes = new Set(named.map((r) => r.into.hash));
  const marks = new Set(named.flatMap((r) => (r.into.mark === undefined ? [] : [r.into.mark])));
  let later = records.filter((r) => !named.includes(r) && keptPathOf(r.copy) === path);
  for (;;) {
    const next = later.filter(
      (r) => hashes.has(r.after.hash) || r.after.marks.some((m) => marks.has(m)),
    );
    if (next.length === 0) break;
    for (const r of next) {
      hashes.add(r.into.hash);
      if (r.into.mark !== undefined) marks.add(r.into.mark);
    }
    later = later.filter((r) => !next.includes(r));
  }

  if (hashes.has(kept.hash)) return true;
  return marks.size > 0 && kept.text.split("\n").some((line) => marks.has(line));
}

/** Write one settling down. Throws, writing nothing, when the log will not read. */
export function recordSettledCopy(record: Omit<SettledCopy, "at">, now: number): Promise<void> {
  const line = settledCopyLine({ ...record, at: tombstoneAt(now) });
  return appendToDeletionLog((text) =>
    text === "" || text.endsWith("\n") ? `${text}${line}\n` : `${text}\n${line}\n`,
  );
}
