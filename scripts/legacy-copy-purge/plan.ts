// What taking a named legacy conflict copy out of sync would do, and why a path
// is not one this tool touches. Reads an AppData directory and changes nothing.
//
// A path is accepted by its shape and by what the palace says of it today, and
// the list is refused as a whole: one refusal and nothing is planned.

import { lstatSync } from "node:fs";
import { join } from "node:path";
import { resolvePalace } from "../../src/palace";
import { contentHash } from "../../src/platform/app/content-hash";
import { inSyncRange } from "../../src/platform/sync/syncFs";
import { Refused, strictRead, type TextFile } from "../adjudicated-copies/write";

export const STATE_FILE = "sync-state.json";
export const BASE_DIR = "sync-base";

export type Group = "collector" | "index" | "memory";

const COPY = "\\.conflict-[0-9a-f]+";
const ID = "[A-Za-z0-9][A-Za-z0-9_-]*";

// kind: what the palace must call it, null for nothing. disk: whether a local
// file is expected, and is removed here. An index copy still on this disk would
// be uploaded again by the very pass that purges it (drainPurge drops its
// snapshot entry before the scan), so it is refused rather than queued.
const GROUPS: Record<Group, { shape: RegExp; kind: string | null; inRange: boolean; disk: boolean }> = {
  collector: {
    shape: new RegExp(`^info-collector-${ID}${COPY}\\.json$`),
    kind: "info-collector-legacy",
    inRange: false,
    disk: true,
  },
  index: {
    shape: new RegExp(`^observations/index${COPY}\\.md$`),
    kind: "observation-misc",
    inRange: true,
    disk: false,
  },
  memory: {
    shape: new RegExp(`^memory-${ID}/${ID}(?:${COPY})+\\.(?:md|json)$`),
    kind: null,
    inRange: false,
    disk: false,
  },
};

export function groupOf(path: string): Group | null {
  for (const [name, g] of Object.entries(GROUPS)) if (g.shape.test(path)) return name as Group;
  return null;
}

/** sync-state.json, as far as this tool reads it. Every other field is carried. */
export interface State {
  [field: string]: unknown;
  snapshot: Record<string, { hash?: unknown } | null>;
  drive: Record<string, unknown> & { dataFolderId: string; fileIds: Record<string, string> };
  purge: string[];
}

export interface Row {
  path: string;
  group: Group;
  kind: string | null;
  inRange: boolean;
  disk: TextFile | null;
  base: TextFile | null;
  snapshot: boolean;
  fileId: boolean;
  queued: boolean;
  /** Whether the bytes here are what sync last saw at this path in the remote. */
  matches: "yes" | "no" | "unknown";
}

export interface Plan {
  rows: Row[];
  state: State;
  stateFile: TextFile;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// The file at a path under root, or null when nothing is there. No part of the
// way to it may be a symlink.
export function readInside(root: string, path: string): TextFile | null {
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i += 1) {
    const dir = join(root, ...parts.slice(0, i));
    let directory: boolean;
    try {
      directory = lstatSync(dir).isDirectory();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Refused([`${dir} does not read: ${String(e)}`]);
    }
    if (!directory) throw new Refused([`${dir} is not a directory`]);
  }
  return strictRead(join(root, path));
}

function readState(root: string): { state: State; file: TextFile } {
  const at = join(root, STATE_FILE);
  const refusal = (why: string) => new Refused([`${at} ${why}`]);
  const file = strictRead(at);
  if (file === null) throw refusal("is not there");
  let value: unknown;
  try {
    value = JSON.parse(file.text);
  } catch {
    throw refusal("does not parse");
  }
  if (!isObject(value)) throw refusal("is not an object");
  // Written back whole, so it has to survive a parse and a print unchanged.
  if (JSON.stringify(value, null, 2) !== file.text) throw refusal("is not as the app writes it");
  const { snapshot, drive, purge = [], purgeAccount = null } = value;
  if (!isObject(snapshot)) throw refusal("has no snapshot");
  if (!isObject(drive) || !isObject(drive.fileIds) || typeof drive.dataFolderId !== "string") {
    throw refusal("names no Drive: this device is signed out or has never synced");
  }
  if (Object.values(drive.fileIds).some((id) => typeof id !== "string")) throw refusal("has a file id that is not one");
  if (!Array.isArray(purge) || purge.some((p) => typeof p !== "string")) throw refusal("has no readable purge queue");
  // A tagged queue belongs to an account that signed out (state.ts).
  if (purgeAccount !== null) throw refusal("has a purge queue tagged with a signed-out account");
  return { state: { ...value, purge } as unknown as State, file };
}

// Every other thing the state uses this Drive id for. The backend deletes the
// cached id whatever the file behind it is called now, and a file renamed in
// Drive is listed under its new name with the old entry left behind.
function otherUses(drive: State["drive"], path: string, id: string): string[] {
  const out: string[] = [];
  for (const [field, value] of Object.entries(drive)) {
    if (value === id) out.push(field);
    if (!isObject(value)) continue;
    for (const [name, other] of Object.entries(value)) {
      if (other === id && !(field === "fileIds" && name === path)) out.push(`${field} ${name}`);
    }
  }
  return out;
}

async function rowFor(root: string, path: string, group: Group, state: State): Promise<Row> {
  const want = GROUPS[group];
  const kind = resolvePalace(path)?.row.kind ?? null;
  const inRange = inSyncRange(path);
  if (kind !== want.kind || inRange !== want.inRange) {
    throw new Refused([`the palace has it as ${kind ?? "nothing"}, ${inRange ? "in" : "out of"} sync range`]);
  }
  const disk = readInside(root, path);
  const base = readInside(root, `${BASE_DIR}/${path}`);
  if (disk !== null && !want.disk) {
    throw new Refused(["it is on this disk, and this shape is only purged where it is not"]);
  }
  const bytes = [disk, base].filter((f) => f !== null);
  for (const file of path.endsWith(".json") ? bytes : []) {
    try {
      JSON.parse(file.text);
    } catch {
      throw new Refused(["its bytes here do not parse"]);
    }
  }
  const snapshot = state.snapshot[path] !== undefined;
  const fileId = state.drive.fileIds[path] !== undefined;
  const queued = state.purge.includes(path);
  if (bytes.length === 0 && !snapshot && !fileId && !queued) throw new Refused(["nothing here knows of it"]);
  if (fileId) {
    const uses = otherUses(state.drive, path, state.drive.fileIds[path]!);
    if (uses.length > 0) throw new Refused([`its Drive id is also that of ${uses.join(", ")}`]);
  }
  const known = snapshot ? state.snapshot[path]?.hash : undefined;
  const hashes = await Promise.all(bytes.map((f) => contentHash(f.bytes)));
  const matches = typeof known !== "string" || hashes.length === 0 ? "unknown" : hashes.includes(known) ? "yes" : "no";
  return { path, group, kind, inRange, disk, base, snapshot, fileId, queued, matches };
}

/** What would be done about every path, or Refused with everything that is wrong. */
export async function planPurge(root: string, paths: readonly string[]): Promise<Plan> {
  const refusals: string[] = [];
  if (paths.length === 0) refusals.push("no path is named");
  if (new Set(paths).size !== paths.length) refusals.push("a path is named twice");
  // The shapes first: a path of none of them is not one to go and look at.
  const groups = paths.map(groupOf);
  groups.forEach((g, i) => {
    if (g === null) refusals.push(`${paths[i]}: not one of the three shapes`);
  });
  if (refusals.length > 0) throw new Refused(refusals);

  const { state, file } = readState(root);
  const rows: Row[] = [];
  for (const [i, path] of paths.entries()) {
    try {
      rows.push(await rowFor(root, path, groups[i]!, state));
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      refusals.push(...e.refusals.map((why) => `${path}: ${why}`));
    }
  }
  if (refusals.length > 0) throw new Refused(refusals);
  return { rows, state, stateFile: file };
}

/** The paths with no bytes here: what is deleted from Drive has no copy to go back to. */
export function withoutBytes(plan: Plan): string[] {
  return plan.rows.filter((r) => r.disk === null && r.base === null).map((r) => r.path);
}

/** The list as a person reads it. */
export function report(plan: Plan): string {
  const out: string[] = [];
  for (const r of plan.rows) {
    const here = r.disk !== null || r.base !== null;
    const seen = [
      ...(r.disk ? ["disk"] : []),
      ...(r.base ? ["sync-base"] : []),
      ...(r.snapshot ? ["snapshot"] : []),
      ...(r.fileId ? ["drive.fileIds"] : []),
      ...(r.queued ? ["purge queue"] : []),
    ];
    const would = [
      here ? "backed up" : "NO BACKUP, no bytes here",
      r.queued ? "already queued" : "queued for permanent deletion from Drive",
      ...(r.disk ? ["removed from this disk"] : []),
    ];
    out.push(
      r.path,
      `  kind ${r.kind ?? "none"}, ${r.inRange ? "in" : "out of"} sync range; seen in ${seen.join(", ")}`,
      `  bytes here are what sync last saw in the remote: ${r.matches}`,
      `  would be: ${would.join("; ")}`,
    );
  }
  const others = plan.state.purge.filter((p) => !plan.rows.some((r) => r.path === p));
  out.push(`In the purge queue besides these: ${others.length}`);
  if (plan.state.autoSync !== true) out.push("Auto-sync is off here: the queue waits for a pass.");
  return out.join("\n");
}
