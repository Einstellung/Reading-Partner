// Finding the parked copies and asking for a run for each (docs/59 §6).
//
// Every device sweeps, on its memory round. The run is keyed by the conflict's
// content (conflicts.ts), so two devices asking for the same one reach the same
// run file, and whichever device's runner sees it pending first executes it
// (legion/schedule due.ts). The sweep only ever creates pending runs; it never
// calls the model.
//
// A copy that was settled already is not asked about again, whether or not its
// run is still in the hot layer. One the deletion log says was settled into the
// file beside it is sync's to take away (platform/sync/settled-copies.ts). One
// an earlier run settled and nothing recorded, from before settlings were
// recorded or by a device that does not, stays where it is for a person: a
// second settling would record it, and so delete it on every device.
//
// Two rules are pure functions here, so both devices reach the same answer:
//
//   duplicates   two runs under one key but different ids — a file written
//                before the id was derived from the key, or by hand — keep the
//                lexicographically smaller id; the other is cancelled with a
//                line naming the winner.
//   loop guard   a conflict where both sides were themselves written by an
//                adjudication is never adjudicated again. An observation
//                carries `resolvedBy` in its frontmatter; any other file is
//                matched by digest against what finished runs wrote, which
//                their progress line records.

import type { LedgerLine } from "../../legion/ledger";
import { deriveRunId } from "../../legion/run";
import type { Run } from "../../legion/run/types";
import { isTerminal } from "../../legion/run/types";
import { isNamed, isSettledInto, type SettledCopy } from "../../platform/app/settled-copies";
import { parseObservation } from "../observations/files";
import { resolvedByOf } from "../observations/store";
import { bothObservationsAdjudicated, digestOf, hashOf, resolvedByFor } from "./adjudicate";
import {
  adjudicationKey,
  discoverConflicts,
  type ConflictListing,
  type ProseConflict,
} from "./conflicts";

/** The legion kind (docs/55). */
export const ADJUDICATE_KIND = "adjudicate-prose";

/** Who the sweep's runs are delegated by. */
export const SWEEP_DELEGATOR = "prose-conflict-sweep";

// What a finished run says it wrote. The run file keeps it, and it is the only
// provenance a file without frontmatter has besides the ledger's output path.
const WROTE = /^wrote ([0-9a-f]+) to (.+?) as (legion\/\S+)$/;

/** The last line of a run that wrote a file. */
export function wroteLine(path: string, digest: string, resolvedBy: string): string {
  return `wrote ${digest} to ${path} as ${resolvedBy}`;
}

/** Path to the digests adjudications wrote to it, read off finished runs. */
export function writtenDigests(runs: readonly Pick<Run, "state" | "progress">[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const run of runs) {
    if (run.state !== "done" || !run.progress) continue;
    const m = WROTE.exec(run.progress);
    if (!m) continue;
    const set = out.get(m[2]) ?? new Set<string>();
    set.add(m[1]);
    out.set(m[2], set);
  }
  return out;
}

/**
 * Whether both versions of this conflict came out of an adjudication. `kept`
 * and `parked` are the two files' texts.
 */
export function bothSidesAdjudicated(
  conflict: ProseConflict,
  kept: string,
  parked: string,
  written: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (conflict.role.shape === "observation") return bothObservationsAdjudicated(kept, parked);
  const mine = written.get(conflict.path);
  return !!mine && mine.has(conflict.digest) && mine.has(digestOf(kept));
}

/** A folded run, as far as it says which copy it settled into which file. */
export type FoldedRun = Pick<LedgerLine, "kind" | "state" | "brief" | "output">;

// Whether an earlier run already settled this copy: the kept file carries that
// run's mark, or the ledger has the run.
async function settledByEarlierRun(
  conflict: ProseConflict,
  kept: string,
  folded: () => Promise<readonly FoldedRun[]>,
): Promise<boolean> {
  if (conflict.role.shape === "observation") {
    const runId = await deriveRunId(ADJUDICATE_KIND, adjudicationKey(conflict));
    if (resolvedByOf(parseObservation(kept)) === resolvedByFor(runId)) return true;
  }
  return (await folded()).some(
    (line) =>
      line.kind === ADJUDICATE_KIND &&
      line.state === "done" &&
      line.brief === conflict.copyPath &&
      line.output === conflict.path,
  );
}

/** A run to cancel because another run under its key has the smaller id. */
export interface DuplicateRun {
  id: string;
  winner: string;
}

/**
 * The runs that lost to another run under the same key. Only runs that have
 * not stopped are returned: a finished one cannot move back to `cancelled`, and
 * its result is already a plain edit sync carries.
 */
export function duplicateRuns(
  runs: readonly Pick<Run, "id" | "idempotencyKey" | "state">[],
): DuplicateRun[] {
  const winners = new Map<string, string>();
  for (const run of runs) {
    if (run.idempotencyKey === undefined) continue;
    const best = winners.get(run.idempotencyKey);
    if (best === undefined || run.id < best) winners.set(run.idempotencyKey, run.id);
  }
  const out: DuplicateRun[] = [];
  for (const run of runs) {
    if (run.idempotencyKey === undefined || isTerminal(run.state)) continue;
    const winner = winners.get(run.idempotencyKey);
    if (winner !== undefined && winner !== run.id) out.push({ id: run.id, winner });
  }
  return out;
}

/** The line a cancelled duplicate carries. */
export function duplicateLine(winner: string): string {
  return `duplicate of ${winner}`;
}

export interface SweepDeps {
  list: ConflictListing;
  read(path: string): Promise<string | null>;
  /** Every run of the adjudicate kind on this device. */
  runs(): Promise<Run[]>;
  /** The settlings the deletion log carries. Asked for only when there is a copy to look at. */
  settled(): Promise<readonly SettledCopy[]>;
  /** The runs the ledger has folded. Asked for only when nothing nearer says a copy was settled. */
  folded(): Promise<readonly FoldedRun[]>;
  /** Stop a duplicate, leaving the winner's id on it. */
  cancelDuplicate(duplicate: DuplicateRun): Promise<void>;
  /** Ask legion for one run. Idempotent by key. */
  delegate(input: { idempotencyKey: string; brief: string }): Promise<void>;
}

export interface SweepResult {
  /** Keys a run was asked for this time. */
  delegated: string[];
  /** Copies left for a person by the loop guard. */
  guarded: string[];
  /** Copies the log says were settled into the file beside them: sync takes them. */
  settled: string[];
  /** Copies an earlier run settled and nothing recorded: left for a person. */
  unrecorded: string[];
  /** Duplicate run ids cancelled. */
  cancelled: string[];
}

/** One look for parked copies. Never calls a model. */
export async function sweepProseConflicts(deps: SweepDeps): Promise<SweepResult> {
  const result: SweepResult = {
    delegated: [],
    guarded: [],
    settled: [],
    unrecorded: [],
    cancelled: [],
  };
  const runs = await deps.runs();
  for (const duplicate of duplicateRuns(runs)) {
    await deps.cancelDuplicate(duplicate);
    result.cancelled.push(duplicate.id);
  }

  const conflicts = await discoverConflicts(deps.list);
  if (conflicts.length === 0) return result;
  const known = new Set(runs.map((run) => run.idempotencyKey).filter((k): k is string => !!k));
  const written = writtenDigests(runs);
  const records = await deps.settled();
  let ledger: Promise<readonly FoldedRun[]> | null = null;
  const folded = () => (ledger ??= deps.folded());
  for (const conflict of conflicts) {
    const key = adjudicationKey(conflict);
    if (known.has(key)) continue;
    const [kept, parked] = await Promise.all([deps.read(conflict.path), deps.read(conflict.copyPath)]);
    if (kept === null || parked === null) continue;
    const hash = await hashOf(parked);
    if (isSettledInto(records, conflict.copyPath, hash, { hash: await hashOf(kept), text: kept })) {
      result.settled.push(conflict.copyPath);
      continue;
    }
    if (
      !isNamed(records, conflict.copyPath, hash) &&
      (await settledByEarlierRun(conflict, kept, folded))
    ) {
      result.unrecorded.push(conflict.copyPath);
      continue;
    }
    if (bothSidesAdjudicated(conflict, kept, parked, written)) {
      result.guarded.push(conflict.copyPath);
      continue;
    }
    await deps.delegate({ idempotencyKey: key, brief: conflict.copyPath });
    result.delegated.push(key);
  }
  return result;
}
