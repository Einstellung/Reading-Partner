// Live wiring of prose adjudication (docs/59 §6): the worker legion runs, and
// the sweep the memory round (src/presence/round.ts) calls on every device.
//
// The model call is background work nobody is waiting on, so it runs on the
// everyday tier ("prep") and is accounted as the dream's is — the plan
// budget, spent as "distill" — the same class as dream.

import { appLedger } from "../../legion/ledger";
import { registerWorker } from "../../legion/runner/worker";
import { appRunner } from "../../legion/runner/runner";
import { appRuns } from "../../legion/run";
import { appData } from "../../platform/app/appdata";
import { readDeletionLog } from "../../platform/app/deleted-books";
import { parseSettledCopies, recordSettledCopy } from "../../platform/app/settled-copies";
import { callModel } from "../../ai/model-call";
import { observationFs } from "../live/fs";
import { serializeObservation } from "../observations/files";
import { ObservationFileStore } from "../observations/store";
import type { AdjudicateDeps } from "./adjudicate";
import type { ConflictListing } from "./conflicts";
import {
  ADJUDICATE_KIND,
  SWEEP_DELEGATOR,
  duplicateLine,
  sweepProseConflicts,
  type FoldedRun,
  type SweepResult,
} from "./sweep";
import { adjudicateWorker, type AdjudicateDepsFor } from "./worker";

export { ADJUDICATE_KIND };

const liveListing: ConflictListing = {
  files: (dir) => observationFs.listDir(dir === "" ? "." : dir),
  async dirs(dir) {
    try {
      const entries = await appData.readDir(dir === "" ? "." : dir);
      return entries.filter((e) => e.isDirectory).map((e) => e.name);
    } catch {
      return [];
    }
  },
};

const liveDeps: AdjudicateDepsFor = (signal): AdjudicateDeps => ({
  fs: observationFs,
  observations: new ObservationFileStore(observationFs),
  serializeObservation,
  recordSettled: (record) => recordSettledCopy(record, Date.now()),
  callModel: ({ systemPrompt, task }) =>
    callModel("prep", "plan", systemPrompt, task, { signal, onProgress: () => {} }, {
      spend: { caller: "distill" },
    }),
});

/**
 * Hand legion the adjudicate-prose kind. Synced, so the run file is what the
 * devices share: whichever device's runner sees it pending first takes it, and
 * the others see it `running` once that is synced. Not delegable: the brief is
 * a path the sweep writes, not something the soul would.
 */
export function registerProseAdjudicateWorker(depsFor: AdjudicateDepsFor = liveDeps): void {
  registerWorker({
    kind: ADJUDICATE_KIND,
    tier: "synced",
    agent: true,
    run: adjudicateWorker(depsFor),
  });
}

async function foldedRuns(): Promise<FoldedRun[]> {
  const ledger = appLedger();
  const out: FoldedRun[] = [];
  for (const day of await ledger.days()) out.push(...(await ledger.read(day)));
  return out;
}

/** One sweep on this device. Never throws. */
export async function sweepProseConflictsNow(): Promise<SweepResult | null> {
  const runs = appRuns();
  try {
    return await sweepProseConflicts({
      list: liveListing,
      read: (path) => observationFs.read(path),
      runs: () => runs.list({ kind: ADJUDICATE_KIND }),
      settled: async () => parseSettledCopies(await readDeletionLog()),
      folded: foldedRuns,
      async cancelDuplicate({ id, winner }) {
        const run = await runs.get(id);
        if (!run) return;
        if (run.state === "pending") {
          await runs.transition(id, "cancelled", { progress: duplicateLine(winner) });
          return;
        }
        await runs.report(id, duplicateLine(winner));
        await appRunner().cancel(id);
      },
      async delegate({ idempotencyKey, brief }) {
        await appRunner().delegate({
          kind: ADJUDICATE_KIND,
          idempotencyKey,
          delegator: { kind: "program", name: SWEEP_DELEGATOR },
          brief,
        });
      },
    });
  } catch (e) {
    console.warn("the prose conflict sweep failed", e);
    return null;
  }
}
