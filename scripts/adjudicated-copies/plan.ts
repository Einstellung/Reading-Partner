// Which conflict copies adjudicated before settlings were recorded (docs/59 §6)
// would qualify for a record today, and why each of the others does not.
//
// A list for a person to read before anything is decided. Pure: it is handed
// what is on the disk as text and hands back rows, and it neither writes nor
// deletes nor builds anything that could.

import { resolvedByFor } from "../../src/memory/adjudicate/adjudicate";
import { parseConflictPath } from "../../src/memory/adjudicate/conflicts";
import { ADJUDICATE_KIND, type FoldedRun } from "../../src/memory/adjudicate/sweep";
import { parseObservation } from "../../src/memory/observations/files";
import { resolvedByOf } from "../../src/memory/observations/store";
import { contentHash } from "../../src/platform/app/content-hash";
import { isNamed, type SettledCopy } from "../../src/platform/app/settled-copies";
import { encode, textDigest } from "../../src/platform/sync/merge/text";

/** A finished run, from the ledger or still in the hot layer (no briefHash there). */
export type FinishedRun = FoldedRun & { id: string; briefHash?: string | null; endedAt?: number };

/** The one condition a person may waive, copy by copy (record.ts). */
export const DIGEST_MISMATCH = "the bytes do not match the digest in the name";

export interface CopyOnDisk {
  path: string;
  /** The copy as it is here, or null when it is not. */
  local: string | null;
  /** What sync last agreed the copy holds (sync-base/), or null. */
  base: string | null;
  /** The hash sync-state.json's snapshot has for it, or null when it has no entry. */
  snapshotHash: string | null;
}

export interface BackfillInput {
  copies: readonly CopyOnDisk[];
  runs: readonly FinishedRun[];
  /** The text of a kept file, or null when it is not here. */
  kept: ReadonlyMap<string, string | null>;
  deletedObservations: ReadonlySet<string>;
  /** Settlings already in the deletion log. */
  records: readonly SettledCopy[];
}

export interface BackfillRow {
  copy: string;
  kept: string | null;
  qualifies: boolean;
  /** Every condition that failed. Empty exactly when it qualifies. */
  reasons: string[];
  runId: string | null;
  /** The content hash of the copy's bytes, where they are here to hash. */
  hash: string | null;
  /** What the bytes were matched against besides the digest in the name. */
  matched: ("digest" | "briefHash" | "snapshot")[];
  /** Where this device knows the copy from. */
  seenIn: ("local" | "sync-base" | "snapshot")[];
}

const OBSERVATION = /^observations\/(m-[0-9a-f]{16})\.md$/;

async function rowFor(copy: CopyOnDisk, input: BackfillInput): Promise<BackfillRow> {
  const reasons: string[] = [];
  const matched: BackfillRow["matched"] = [];
  const seenIn: BackfillRow["seenIn"] = [];
  if (copy.local !== null) seenIn.push("local");
  if (copy.base !== null) seenIn.push("sync-base");
  if (copy.snapshotHash !== null) seenIn.push("snapshot");

  const row = (kept: string | null, runId: string | null, hash: string | null): BackfillRow => ({
    copy: copy.path,
    kept,
    qualifies: reasons.length === 0,
    reasons,
    runId,
    hash,
    matched,
    seenIn,
  });

  const conflict = parseConflictPath(copy.path);
  if (!conflict) {
    reasons.push("not a conflict copy of a kind that is adjudicated");
    return row(null, null, null);
  }

  // The run: done, about this very path, and it wrote the file beside it.
  const about = input.runs.filter((r) => r.kind === ADJUDICATE_KIND && r.brief === copy.path);
  const done = about.filter((r) => r.state === "done" && r.output === conflict.path);
  if (about.length === 0) reasons.push("no finished run is about this copy");
  else if (done.length === 0) {
    const said = about.map((r) => `${r.id} ${r.state}, output ${r.output ?? "none"}`).join("; ");
    reasons.push(`no done run wrote ${conflict.path} (${said})`);
  }
  const ids = [...new Set(done.map((r) => r.id))];

  // The kept file: here, and carrying that run's mark.
  const keptText = input.kept.get(conflict.path) ?? null;
  const by = keptText === null ? null : resolvedByOf(parseObservation(keptText));
  if (keptText === null) reasons.push("the kept file is not here");
  else if (conflict.role.shape !== "observation") reasons.push("the kept file's kind carries no resolvedBy");
  else if (by === null) reasons.push("the kept file carries no resolvedBy");
  else if (ids.length > 0 && !ids.some((id) => by === resolvedByFor(id))) {
    reasons.push(`the kept file's resolvedBy is ${by}, not ${ids.map(resolvedByFor).join(" or ")}`);
  }
  const runId = ids.find((id) => by === resolvedByFor(id)) ?? ids[0] ?? null;
  const observationId = OBSERVATION.exec(conflict.path)?.[1];
  if (observationId !== undefined && input.deletedObservations.has(observationId)) {
    reasons.push("the kept observation has been deleted");
  }

  // The bytes: the ones the name's digest was taken from, and whatever else is
  // known about them says the same.
  const text = copy.local ?? copy.base;
  if (text === null) {
    reasons.push("the copy's bytes are not here to check");
    return row(conflict.path, runId, null);
  }
  const hash = await contentHash(encode(text));
  if (copy.local !== null && copy.base !== null && copy.local !== copy.base) {
    reasons.push("the copy here is not what sync last agreed it holds");
  }
  if (textDigest(encode(text)) === conflict.digest) matched.push("digest");
  else reasons.push(DIGEST_MISMATCH);
  const briefHashes = new Set(done.flatMap((r) => (typeof r.briefHash === "string" ? [r.briefHash] : [])));
  if (briefHashes.size > 0) {
    if (briefHashes.size === 1 && briefHashes.has(hash)) matched.push("briefHash");
    else reasons.push("the bytes do not match the briefHash in the ledger");
  }
  if (copy.snapshotHash !== null) {
    if (copy.snapshotHash === hash) matched.push("snapshot");
    else reasons.push("sync last saw other bytes at this path in the remote");
  }
  if (isNamed(input.records, copy.path, hash)) reasons.push("already recorded in the deletion log");
  return row(conflict.path, runId, hash);
}

/** One row per copy, in path order. */
export async function planBackfill(input: BackfillInput): Promise<BackfillRow[]> {
  const rows: BackfillRow[] = [];
  for (const copy of input.copies) rows.push(await rowFor(copy, input));
  return rows.sort((a, b) => (a.copy < b.copy ? -1 : a.copy > b.copy ? 1 : 0));
}

/** The list as a person reads it. */
export function backfillReport(rows: readonly BackfillRow[]): string {
  const yes = rows.filter((r) => r.qualifies);
  const no = rows.filter((r) => !r.qualifies);
  const out = [`Would qualify: ${yes.length}`];
  for (const r of yes) {
    out.push(
      `  ${r.copy}`,
      `    kept ${r.kept}, run ${r.runId}`,
      `    bytes ${r.hash}, matched ${r.matched.join(", ")}; seen in ${r.seenIn.join(", ")}`,
    );
  }
  out.push(`Would not: ${no.length}`);
  for (const r of no) {
    out.push(`  ${r.copy}`, ...r.reasons.map((reason) => `    ${reason}`));
    out.push(`    seen in ${r.seenIn.join(", ") || "the ledger only"}`);
  }
  return out.join("\n");
}
