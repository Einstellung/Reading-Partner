// Records the settling of conflict copies adjudicated before settlings were
// recorded (docs/59 §6), for copies named one by one. Prints the lines it would
// append; with --write it appends them to the deletion log in that directory and
// changes nothing else there. Quit the app first: it rewrites the same file.
//
// The log as it was goes to <backup>.<moment>, outside the directory.
//
// Usage:
//   bun scripts/adjudicated-copies-record.ts <AppData dir> --copy <path> [--copy <path>]...
//       [--accept-digest-mismatch <path>]... [--write --backup <file>]

import { appendRecords, planLines, Refused } from "./adjudicated-copies/write";

const USAGE =
  "usage: bun scripts/adjudicated-copies-record.ts <AppData dir> --copy <path> [--copy <path>]...\n" +
  "           [--accept-digest-mismatch <path>]... [--write --backup <file>]";

interface Args {
  root: string;
  copies: string[];
  acceptDigestMismatch: string[];
  write: boolean;
  backup: string | null;
}

function parseArgs([root, ...rest]: string[]): Args | null {
  if (!root || root.startsWith("-")) return null;
  const args: Args = { root, copies: [], acceptDigestMismatch: [], write: false, backup: null };
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === "--write") {
      args.write = true;
      continue;
    }
    i += 1;
    const value = rest[i];
    if (!value || value.startsWith("-")) return null;
    if (flag === "--copy") args.copies.push(value);
    else if (flag === "--accept-digest-mismatch") args.acceptDigestMismatch.push(value);
    else if (flag === "--backup" && args.backup === null) args.backup = value;
    else return null;
  }
  if (args.copies.length === 0 || args.write !== (args.backup !== null)) return null;
  return args;
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    if (args.backup !== null) {
      const out = await appendRecords(args.root, args, { backup: args.backup, now: Date.now() });
      console.log(out.lines.join("\n"));
      console.error(`Appended ${out.lines.length}. The log as it was: ${out.backup}`);
    } else {
      console.log((await planLines(args.root, args)).join("\n"));
      console.error("Nothing written. --write --backup <file> appends these lines.");
    }
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(["Refused. The log is as it was.", ...e.refusals.map((r) => `  ${r}`)].join("\n"));
    process.exit(1);
  }
}
