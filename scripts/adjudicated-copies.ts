// A dry run, and only that: which conflict copies adjudicated before settlings
// were recorded (docs/59 §6) would qualify for a record, and why the others do
// not. Reads one AppData directory and prints; nothing in it writes.
//
// Usage:
//   bun scripts/adjudicated-copies.ts <AppData dir> [--json]

import { backfillReport, planBackfill } from "./adjudicated-copies/plan";
import { readBackfillInput } from "./adjudicated-copies/read";

if (import.meta.main) {
  const [root, flag] = process.argv.slice(2);
  if (!root || root.startsWith("-") || (flag !== undefined && flag !== "--json")) {
    console.error("usage: bun scripts/adjudicated-copies.ts <AppData dir> [--json]");
    process.exit(2);
  }
  const rows = await planBackfill(readBackfillInput(root));
  console.log(flag === "--json" ? JSON.stringify(rows, null, 2) : backfillReport(rows));
}
