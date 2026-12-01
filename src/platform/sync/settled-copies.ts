// Which parked conflict copies a pass may take away (docs/59 §6).
//
// The deletion log says a copy's content has been folded back into its file
// (platform/app/settled-copies.ts). That is a claim about two files that travel
// separately, so a pass believes it only of what it can see, all of it at once:
//
//   the copy   is at the path the line names, and its bytes hash to what the
//              line says on every side that has it. A remote copy whose listing
//              carries no hash is not known to be those bytes.
//   the file   is on this device and in the remote, with the same bytes, and
//              those bytes are a file the line recognises.
//
// The second is the order. In the remote: the device that settled the copy
// deletes it there only once the remote holds what it wrote. Here: a device that
// was told before it has the settled file keeps its copy until it does. A file
// edited since the last pass, on either side, fails it until the two agree.
//
// Anything that does not match is left exactly as it is, and asked again next
// pass. Reads only; the deleting is SyncEngine.purgeDead's.

import { isSettledInto, keptPathOf, type SettledCopy } from "../app/settled-copies";
import type { RemoteState } from "./backend";
import { hashBytes } from "./content";
import { decode } from "./merge/text";
import type { LocalFile } from "./syncFs";

export interface SettledCopiesInput {
  records: readonly SettledCopy[];
  // The whole of this device's scan. A partial one must not get here: a file it
  // could not see reads as one this device does not hold.
  local: readonly LocalFile[];
  remote: RemoteState;
  // Names the listing found more than once. The remote's hash is one copy's of
  // several, and a delete by name takes them all.
  ambiguous: ReadonlySet<string>;
  read(path: string): Promise<Uint8Array>;
}

/** What a copy this pass may delete must still be when it does. */
export interface SettledHere {
  /** The content hash its bytes must have. */
  hash: string;
  /** Whether the scan saw it on this device, so that failing to read it is not its absence. */
  here: boolean;
}

/** The copies this pass may delete. */
export async function settledCopies(input: SettledCopiesInput): Promise<Map<string, SettledHere>> {
  const out = new Map<string, SettledHere>();
  const { records, remote, ambiguous } = input;
  if (records.length === 0) return out;
  const local = new Map(input.local.map((f) => [f.path, f]));

  for (const copy of new Set(records.map((r) => r.copy))) {
    const here = local.get(copy);
    const there = remote[copy];
    const kept = keptPathOf(copy);
    if ((!here && !there) || kept === null) continue;
    if (ambiguous.has(copy) || ambiguous.has(kept)) continue;

    const hash = here?.hash ?? there?.hash;
    if (hash === undefined || (there && there.hash !== hash)) continue;

    const mine = local.get(kept);
    const theirs = remote[kept];
    if (!mine || !theirs || theirs.hash === undefined || theirs.hash !== mine.hash) continue;

    let bytes: Uint8Array;
    try {
      bytes = await input.read(kept);
    } catch {
      continue;
    }
    // The bytes as they are now, not as the scan remembered them.
    if ((await hashBytes(bytes)) !== theirs.hash) continue;
    const text = decode(bytes);
    if (text === null) continue;
    if (!isSettledInto(records, copy, hash, { hash: theirs.hash, text })) continue;
    out.set(copy, { hash, here: here !== undefined });
  }
  return out;
}
