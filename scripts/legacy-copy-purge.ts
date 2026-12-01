// Takes legacy sync conflict copies, named one by one, out of sync. Prints what
// it would do; with --write it backs up the bytes that are here, appends the
// paths to the purge queue in sync-state.json, and removes the local
// info-collector copies. It never talks to Drive: the app's next pass drains the
// queue, and what that deletes from Drive is deleted for good, not trashed.
//
// Quit the app first: it holds sync-state.json in memory and writes it whole.
//
// Usage:
//   bun scripts/legacy-copy-purge.ts <AppData dir> --path <path> [--path <path>]...
//       [--write --backup-dir <dir outside AppData>]

import { realpathSync } from "node:fs";
import { Refused } from "./adjudicated-copies/write";
import { planPurge, report, withoutBytes } from "./legacy-copy-purge/plan";
import { purgeCopies } from "./legacy-copy-purge/write";

const USAGE =
  "usage: bun scripts/legacy-copy-purge.ts <AppData dir> --path <path> [--path <path>]...\n" +
  "           [--write --backup-dir <dir outside AppData>]";

interface Args {
  root: string;
  paths: string[];
  backupDir: string | null;
}

function parseArgs([root, ...rest]: string[]): Args | null {
  if (!root || root.startsWith("-")) return null;
  const args: Args = { root, paths: [], backupDir: null };
  let write = false;
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === "--write") {
      write = true;
      continue;
    }
    i += 1;
    const value = rest[i];
    if (!value || value.startsWith("-")) return null;
    if (flag === "--path") args.paths.push(value);
    else if (flag === "--backup-dir" && args.backupDir === null) args.backupDir = value;
    else return null;
  }
  if (args.paths.length === 0 || write !== (args.backupDir !== null)) return null;
  return args;
}

function listed(head: string, paths: readonly string[]): string {
  return [`${head}: ${paths.length}`, ...paths.map((p) => `  ${p}`)].join("\n");
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    if (args.backupDir !== null) {
      const out = await purgeCopies(args.root, args.paths, { backupDir: args.backupDir, now: Date.now() });
      console.log(listed("Queued for permanent deletion from Drive", out.queued));
      console.log(listed("Removed from this disk", out.removed));
      console.log(listed("No bytes here, so no backup", out.withoutBackup));
      console.error(out.backup === null ? "Nothing was left to do." : `Backup: ${out.backup}`);
    } else {
      const plan = await planPurge(realpathSync(args.root), args.paths);
      console.log(report(plan));
      console.log(listed("No bytes here, so no backup", withoutBytes(plan)));
      console.error("Nothing written. --write --backup-dir <dir> does it.");
    }
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(["Refused. Nothing in the directory was changed.", ...e.refusals.map((r) => `  ${r}`)].join("\n"));
    process.exit(1);
  }
}
