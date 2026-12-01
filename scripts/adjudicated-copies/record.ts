// The settlement records for copies a person named one by one, made from the
// same plan the dry run prints. Pure: it answers with the records or with why
// there are none, and it is all or nothing.

import { resolvedByFor } from "../../src/memory/adjudicate/adjudicate";
import { ADJUDICATE_KIND } from "../../src/memory/adjudicate/sweep";
import { resolvedByLine } from "../../src/memory/observations/store";
import { contentHash } from "../../src/platform/app/content-hash";
import { tombstoneAt } from "../../src/platform/app/deleted-books";
import {
  isSettledInto,
  keptPathOf,
  parseSettledCopies,
  settledCopyLine,
  type SettledCopy,
} from "../../src/platform/app/settled-copies";
import { encode } from "../../src/platform/sync/merge/text";
import { DIGEST_MISMATCH, planBackfill, type BackfillInput, type BackfillRow } from "./plan";

/**
 * What a backfilled record says its settling started from: nothing it can name.
 *
 * `after` is how one record vouches for another one's copy: whatever an earlier
 * record wrote, if this one started from it, is in what this one wrote. The file
 * these settlings replaced was not recorded and cannot be worked out now, so a
 * record made here must never be a link in such a chain. No file's hash is all
 * zeros and no mark is listed, so no other record's `into` can meet it.
 */
export const UNKNOWN_AFTER: SettledCopy["after"] = { hash: "0".repeat(32), marks: [] };

export interface RecordRequest {
  copies: readonly string[];
  /** Copies whose bytes may differ from the digest in their name. A subset of `copies`. */
  acceptDigestMismatch: readonly string[];
}

export type RecordPlan =
  | { ok: true; records: SettledCopy[]; lines: string[] }
  | { ok: false; refusals: string[] };

/** The record for one copy, of the kept file as it reads now. */
export async function backfillRecord(of: {
  copy: string;
  hash: string;
  kept: string;
  resolvedBy: string;
  settledAt: number;
}): Promise<SettledCopy> {
  return {
    copy: of.copy,
    hash: of.hash,
    into: { hash: await contentHash(encode(of.kept)), mark: resolvedByLine(of.resolvedBy) },
    after: { hash: UNKNOWN_AFTER.hash, marks: [] },
    at: tombstoneAt(of.settledAt),
  };
}

// The lines about the run whose mark the kept file carries.
function linesOf(row: BackfillRow, input: Pick<BackfillInput, "runs">) {
  return input.runs.filter(
    (r) =>
      r.kind === ADJUDICATE_KIND &&
      r.state === "done" &&
      r.id === row.runId &&
      r.brief === row.copy &&
      r.output === row.kept,
  );
}

function refusalsFor(row: BackfillRow, input: Pick<BackfillInput, "runs">, waived: boolean): string[] {
  if (!waived) return row.reasons;
  if (!row.reasons.includes(DIGEST_MISMATCH)) {
    return [...row.reasons, "its digest is not what is wrong: there is nothing to accept"];
  }
  const others = row.reasons.filter((r) => r !== DIGEST_MISMATCH);
  const vouched =
    row.hash !== null &&
    row.matched.includes("briefHash") &&
    linesOf(row, input).some((line) => line.briefHash === row.hash);
  return vouched ? others : [...others, `${DIGEST_MISMATCH}, and no briefHash of its run stands in for it`];
}

/**
 * The records for the named copies, or every reason there are none. `input` is
 * what is on the disk; `log` is the deletion log they would be appended to.
 */
export async function planRecords(
  request: RecordRequest,
  input: Omit<BackfillInput, "records">,
  log: string,
): Promise<RecordPlan> {
  const refusals: string[] = [];
  const existing = parseSettledCopies(log);
  const rows = new Map((await planBackfill({ ...input, records: existing })).map((r) => [r.copy, r]));

  if (request.copies.length === 0) refusals.push("no copy is named");
  if (new Set(request.copies).size !== request.copies.length) refusals.push("a copy is named twice");
  for (const path of request.acceptDigestMismatch) {
    if (!request.copies.includes(path)) refusals.push(`${path}: accepted, but not one of the named copies`);
  }

  const records: SettledCopy[] = [];
  for (const copy of request.copies) {
    const refuse = (why: string) => refusals.push(`${copy}: ${why}`);
    const row = rows.get(copy);
    if (!row) {
      refuse("not a copy this directory knows of");
      continue;
    }
    const why = refusalsFor(row, input, request.acceptDigestMismatch.includes(copy));
    why.forEach(refuse);
    if (why.length > 0) continue;

    const kept = row.kept === null ? undefined : input.kept.get(row.kept);
    const ended = linesOf(row, input).flatMap((r) => (r.endedAt === undefined ? [] : [r.endedAt]));
    if (typeof kept !== "string" || row.hash === null || row.runId === null || ended.length === 0) {
      refuse("the kept file, the bytes, the run or the moment it ended is missing");
      continue;
    }
    const record = await backfillRecord({
      copy,
      hash: row.hash,
      kept,
      resolvedBy: resolvedByFor(row.runId),
      // The run's own moment, so that the same settling is the same line.
      settledAt: Math.min(...ended),
    });
    // Read back as sync will: the line is the record, and alone it recognises
    // the kept file by its bytes and, separately, by its mark.
    const [back, ...more] = parseSettledCopies(settledCopyLine(record));
    const recognises = (hash: string, text: string) =>
      back !== undefined && isSettledInto([back], copy, record.hash, { hash, text });
    if (more.length > 0 || JSON.stringify(back) !== JSON.stringify(record)) refuse("the line does not read back");
    else if (!recognises(record.into.hash, "")) refuse("the line does not recognise the kept file's bytes");
    else if (!recognises("", kept)) refuse("the line does not recognise the kept file's mark");
    else records.push(record);
  }

  // What was already recorded about the same files says exactly what it said.
  for (const s of existing) {
    const path = keptPathOf(s.copy);
    const text = path === null ? undefined : input.kept.get(path);
    if (typeof text !== "string") continue;
    const kept = { hash: await contentHash(encode(text)), text };
    const before = isSettledInto(existing, s.copy, s.hash, kept);
    if (isSettledInto([...existing, ...records], s.copy, s.hash, kept) !== before) {
      refusals.push(`${s.copy}: the new records would change what is already recorded about it`);
    }
  }

  if (refusals.length > 0) return { ok: false, refusals };
  return { ok: true, records, lines: records.map(settledCopyLine) };
}
