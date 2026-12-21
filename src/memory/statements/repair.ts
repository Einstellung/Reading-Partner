// The repair for contradicting knowns already on disk: a standing "does not
// know X" next to a later standing "understands X" the reader wrote, both left
// by statement_write before it learned to retire the first (polarity.ts). The
// negative one is pointed at the positive one with markSuperseded, the same
// edit a write makes today, and stays in the file.
//
// Idempotent, and quiet on a clean file: the pairs are computed from standing
// statements only, so a negative already pointed somewhere is never paired
// again, and with no pair nothing is written — statements.json is synced, and a
// repair that rewrote it on every round would cost a revision each time
// (docs/platform/59). Two devices repairing the same pair before they sync
// write the same `supersededBy` on the same record, which the records merge
// takes as one edit.

import { overturnedNegativeKnownPairs, type OverturnedPair } from "./polarity";
import type { StatementStore } from "./store";

export async function repairOverturnedNegativeKnowns(
  store: Pick<StatementStore, "listStatements" | "markSuperseded">,
): Promise<OverturnedPair[]> {
  const pairs = overturnedNegativeKnownPairs(await store.listStatements());
  const done: OverturnedPair[] = [];
  for (const pair of pairs) {
    // Null when the record went away or got pointed elsewhere in between; the
    // first pointer wins (store.ts).
    if (await store.markSuperseded(pair.negativeId, pair.positiveId)) done.push(pair);
  }
  return done;
}
