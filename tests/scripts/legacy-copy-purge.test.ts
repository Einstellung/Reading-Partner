// Taking named legacy conflict copies out of sync (scripts/legacy-copy-purge.ts):
// what it refuses, what it leaves on disk, and what the app's own engine then
// does with the queue it wrote. Fixtures only, and every name is made up.

import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Refused } from "../../scripts/adjudicated-copies/write";
import { planPurge, report } from "../../scripts/legacy-copy-purge/plan";
import { purgeCopies } from "../../scripts/legacy-copy-purge/write";
import { contentHash } from "../../src/platform/app/content-hash";
import type { RemoteEntry, SyncBackend } from "../../src/platform/sync/backend";
import { SyncEngine } from "../../src/platform/sync/engine";
import type { BaseStore } from "../../src/platform/sync/localStore";
import type { Snapshot } from "../../src/platform/sync/reconcile";
import { emptyState, loadState, saveState } from "../../src/platform/sync/state";
import type { SyncFs } from "../../src/platform/sync/syncFs";
import { installAppData } from "../support/appdata-fake";

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const CLAIM = "info-collector-device-one.conflict-0a1b2c3d.json";
const CLAIM2 = "info-collector-device-two.conflict-1a1b2c3d.json";
const INDEX = "observations/index.conflict-2a1b2c3d.md";
const ENTRY = "memory-topic-one/m-0123abcd.conflict-3a1b2c3d.md";
const META = "memory-topic-one/meta.conflict-4a1b2c3d.json";
const ALL = [CLAIM, CLAIM2, INDEX, ENTRY, META];
const SCRIPT = join(import.meta.dir, "../../scripts/legacy-copy-purge.ts");

// What is there to be left alone, on disk and in the remote.
const LIVE: Record<string, string> = {
  "info-collector-device-one.json": '{"live":true}',
  "observations/index.md": "- m-0123abcd45678901\n",
  "observations/m-0123abcd45678901.md": "An entry.",
  "observations/m-0123abcd45678901.conflict-5a1b2c3d.md": "A parked entry.",
  "settings.json": "{}",
};
const BYTES: Record<string, string> = {
  [CLAIM]: '{"deviceId":"device-one"}',
  [CLAIM2]: '{"deviceId":"device-two"}',
  [INDEX]: "- an older index\n",
};
const enc = (s: string) => new TextEncoder().encode(s);

let dir: string;
let root: string;
let backups: string;

const put = (path: string, text: string | Uint8Array, at = root) => {
  mkdirSync(dirname(join(at, path)), { recursive: true });
  writeFileSync(join(at, path), text);
};
const read = (path: string, at = root) => readFileSync(join(at, path), "utf8");
const state = () => JSON.parse(read("sync-state.json"));

async function makeState(over: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const snapshot: Snapshot = {};
  const fileIds: Record<string, string> = {};
  for (const path of [...ALL, ...Object.keys(LIVE)]) {
    const text = BYTES[path] ?? LIVE[path] ?? "gone from here";
    snapshot[path] = { rev: 3, mtime: 1, size: text.length, hash: await contentHash(enc(text)) };
    fileIds[path] = `id-of-${path}`;
  }
  return {
    ...emptyState(),
    autoSync: true,
    snapshot,
    drive: { fileIds, bookIds: { aa: "id-of-a-book" }, folderId: "f", dataFolderId: "d", booksFolderId: "b" },
    lastSyncAt: 1764000000000.5,
    purge: ["prep-b1/chapters/x.md"],
    later: { field: ["of a newer build"] },
    ...over,
  };
}

async function putState(over: Record<string, unknown> = {}): Promise<void> {
  put("sync-state.json", JSON.stringify(await makeState(over), null, 2));
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "legacy-copy-purge-"));
  root = join(dir, "data");
  backups = join(dir, "backups");
  mkdirSync(root);
  mkdirSync(backups);
  for (const [path, text] of Object.entries(LIVE)) put(path, text);
  put(CLAIM, BYTES[CLAIM]!);
  put(CLAIM2, BYTES[CLAIM2]!);
  put(`sync-base/${CLAIM}`, BYTES[CLAIM]!);
  put(`sync-base/${INDEX}`, BYTES[INDEX]!);
  await putState();
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

// Every path, with its bytes, its mode and when it was written.
function tree(at: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of readdirSync(at, { withFileTypes: true, recursive: true })) {
    const path = join(e.parentPath, e.name);
    const st = statSync(path);
    const bytes = e.isFile() ? readFileSync(path, "base64") : "";
    out.set(path.slice(at.length + 1), `${st.mode} ${st.ino} ${st.mtimeMs} ${bytes}`);
  }
  return out;
}

const purge = (paths: readonly string[] = ALL, over: { backupDir?: string; beforeRename?: () => void; now?: number } = {}) =>
  purgeCopies(root, paths, { backupDir: backups, now: NOW, ...over });

// Refused both dry and for real, for a reason, with nothing changed anywhere.
async function refuses(paths: readonly string[], reason: string): Promise<void> {
  const before = tree(dir);
  for (const attempt of [() => planPurge(root, paths), () => purge(paths)]) {
    const error = await attempt().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Refused);
    expect((error as Refused).message).toContain(reason);
    expect(tree(dir)).toEqual(before);
  }
}

function run(...args: string[]) {
  const p = Bun.spawnSync(["bun", SCRIPT, ...args]);
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

test("dry: says where each path is seen and what would happen, and touches nothing", async () => {
  const before = tree(dir);
  const text = report(await planPurge(root, ALL));
  expect(tree(dir)).toEqual(before);
  expect(text).toBe(
    [
      CLAIM,
      "  kind info-collector-legacy, out of sync range; seen in disk, sync-base, snapshot, drive.fileIds",
      "  bytes here are what sync last saw in the remote: yes",
      "  would be: backed up; queued for permanent deletion from Drive; removed from this disk",
      CLAIM2,
      "  kind info-collector-legacy, out of sync range; seen in disk, snapshot, drive.fileIds",
      "  bytes here are what sync last saw in the remote: yes",
      "  would be: backed up; queued for permanent deletion from Drive; removed from this disk",
      INDEX,
      "  kind observation-misc, in sync range; seen in sync-base, snapshot, drive.fileIds",
      "  bytes here are what sync last saw in the remote: yes",
      "  would be: backed up; queued for permanent deletion from Drive",
      ENTRY,
      "  kind none, out of sync range; seen in snapshot, drive.fileIds",
      "  bytes here are what sync last saw in the remote: unknown",
      "  would be: NO BACKUP, no bytes here; queued for permanent deletion from Drive",
      META,
      "  kind none, out of sync range; seen in snapshot, drive.fileIds",
      "  bytes here are what sync last saw in the remote: unknown",
      "  would be: NO BACKUP, no bytes here; queued for permanent deletion from Drive",
      "In the purge queue besides these: 1",
    ].join("\n"),
  );
  put(CLAIM, '{"other":1}');
  put(`sync-base/${CLAIM}`, '{"other":1}');
  await putState({ autoSync: false });
  const other = report(await planPurge(root, [CLAIM]));
  expect(other).toContain("what sync last saw in the remote: no");
  expect(other).toContain("Auto-sync is off here");
});

test("written: the queue gains the paths, the local claims go, and no other byte moves", async () => {
  const before = tree(root);
  const was = state();
  const out = await purge();
  expect(out.queued).toEqual(ALL);
  expect(out.removed).toEqual([CLAIM, CLAIM2]);
  expect(out.withoutBackup).toEqual([ENTRY, META]);
  expect(read("sync-state.json")).toBe(JSON.stringify({ ...was, purge: [...was.purge, ...ALL] }, null, 2));
  const after = tree(root);
  for (const gone of [CLAIM, CLAIM2]) before.delete(gone);
  before.delete("sync-state.json");
  after.delete("sync-state.json");
  expect(after).toEqual(before);
});

test("written: byte for byte what the app itself would have saved", async () => {
  await putState({ later: undefined });
  const before = read("sync-state.json");
  await purge();
  const disk = installAppData();
  disk.files.set("sync-state.json", before);
  const loaded = await loadState();
  loaded.purge.push(...ALL);
  await saveState(loaded);
  expect(read("sync-state.json")).toBe(disk.files.get("sync-state.json")!);
});

test("written: a state that never had a queue gains one, and its mode is kept", async () => {
  const { purge: _queue, purgeAccount: _account, ...old } = await makeState();
  put("sync-state.json", JSON.stringify(old, null, 2));
  await purge([ENTRY]);
  expect(state()).toEqual({ ...old, purge: [ENTRY] });
});

test("the backup holds the disk, sync-base and the state as they were, and stays out of AppData", async () => {
  const was = read("sync-state.json");
  const { backup } = await purge();
  expect(backup).toBe(join(backups, "legacy-copy-purge-2026-11-30T20-00-00-000Z"));
  const files = [...tree(backup!)].filter(([, v]) => !v.endsWith(" ")).map(([path]) => path);
  expect(files.sort()).toEqual(
    [`disk/${CLAIM}`, `disk/${CLAIM2}`, `sync-base/${CLAIM}`, `sync-base/${INDEX}`, "sync-state.json"].sort(),
  );
  expect(read("sync-state.json", backup!)).toBe(was);
  expect(read(`disk/${CLAIM}`, backup!)).toBe(BYTES[CLAIM]!);
  expect(read(`sync-base/${INDEX}`, backup!)).toBe(BYTES[INDEX]!);
});

test("a backup that cannot be made stops it", async () => {
  const before = tree(root);
  symlinkSync(root, join(dir, "sly"));
  put("plain", "a file", dir);
  for (const backupDir of [root, join(root, "observations"), join(dir, "sly"), join(dir, "none"), join(dir, "plain")]) {
    await expect(purge(ALL, { backupDir })).rejects.toBeInstanceOf(Refused);
  }
  mkdirSync(join(backups, "legacy-copy-purge-2026-11-30T20-00-00-000Z"));
  await expect(purge()).rejects.toBeInstanceOf(Refused);
  expect(tree(root)).toEqual(before);
});

test("refuses every path that is not one of the three shapes", async () => {
  const bad = [
    ...Object.keys(LIVE),
    "sync-state.json",
    "legion/claim/device-one.conflict-0a1b2c3d.json",
    "info-collector-device-one.conflict-0a1b2c3d.md",
    "info-collector-device-one.conflict-.json",
    "info-collector-../x.conflict-0a1b2c3d.json",
    "info-collector-a/b.conflict-0a1b2c3d.json",
    "observations/index.conflict-0a1b2c3d.json",
    "observations/meta.conflict-0a1b2c3d.json",
    "observations/sub/index.conflict-0a1b2c3d.md",
    "observations/../observations/index.conflict-0a1b2c3d.md",
    "./observations/index.conflict-0a1b2c3d.md",
    "memory-topic-one/m-0123abcd.md",
    "memory-topic-one/deleted-observations.conflict-0a1b2c3d.jsonl",
    "memory-topic-one/sub/a.conflict-0a1b2c3d.md",
    "memory-../a.conflict-0a1b2c3d.md",
    "memory-topic-one/../a.conflict-0a1b2c3d.md",
    "memory-usage-one.conflict-0a1b2c3d.jsonl",
    `sync-base/${CLAIM}`,
    `/${CLAIM}`,
    `${CLAIM}\n`,
    "",
  ];
  for (const path of bad) await refuses([path], "not one of the three shapes");
  await refuses([], "no path is named");
  await refuses([CLAIM, CLAIM], "named twice");
});

test("all or nothing: one bad path refuses the good ones with it", async () => {
  await refuses([...ALL, "observations/m-0123abcd45678901.conflict-5a1b2c3d.md"], "not one of the three shapes");
  await refuses([...ALL, "observations/index.conflict-ffffffff.md"], "nothing here knows of it");
});

test("refuses a copy on this disk that a pass would upload again, or that this tool would not remove", async () => {
  put(INDEX, BYTES[INDEX]!);
  await refuses([INDEX], "it is on this disk");
  put(ENTRY, "here after all");
  await refuses([ENTRY], "it is on this disk");
});

test("refuses symlinks, on the way or at the end, and bytes that do not read or parse", async () => {
  put("elsewhere.json", "{}", dir);
  rmSync(join(root, CLAIM));
  symlinkSync(join(dir, "elsewhere.json"), join(root, CLAIM));
  await refuses([CLAIM], "not a regular file");
  put(CLAIM2, "{half");
  await refuses([CLAIM2], "do not parse");
  put(CLAIM2, new Uint8Array([0xff, 0xfe, 0x00]));
  await refuses([CLAIM2], "does not read");
  rmSync(join(root, CLAIM2));
  mkdirSync(join(root, CLAIM2));
  await refuses([CLAIM2], "not a regular file");
  renameSync(join(root, "sync-base"), join(dir, "base"));
  symlinkSync(join(dir, "base"), join(root, "sync-base"));
  await refuses([INDEX], "is not a directory");
});

test("refuses a state it cannot carry, or that belongs to no signed-in account", async () => {
  await putState({ purgeAccount: "someone@example.com" });
  await refuses(ALL, "tagged with a signed-out account");
  await putState({ drive: { fileIds: {}, bookIds: {} } });
  await refuses(ALL, "names no Drive");
  await putState({ purge: [1] });
  await refuses(ALL, "no readable purge queue");
  put("sync-state.json", JSON.stringify(await makeState()));
  await refuses(ALL, "not as the app writes it");
  put("sync-state.json", "{");
  await refuses(ALL, "does not parse");
  rmSync(join(root, "sync-state.json"));
  await refuses(ALL, "is not there");
  put("state.json", JSON.stringify(await makeState(), null, 2), dir);
  symlinkSync(join(dir, "state.json"), join(root, "sync-state.json"));
  await refuses(ALL, "not a regular file");
});

test("refuses a path whose cached Drive id is now another file's", async () => {
  const s = (await makeState()) as { drive: { fileIds: Record<string, string> } };
  s.drive.fileIds[ENTRY] = "id-of-settings.json";
  await putState(s);
  await refuses([ENTRY], "its Drive id is also that of fileIds settings.json");
  s.drive.fileIds[ENTRY] = "id-of-a-book";
  await putState(s);
  await refuses([ENTRY], "bookIds aa");
  s.drive.fileIds[ENTRY] = "d";
  await putState(s);
  await refuses([ENTRY], "dataFolderId");
});

test("refuses, with nothing done, when a file changes between the plan and the rename", async () => {
  const changes = [
    () => put("sync-state.json", JSON.stringify({ ...state(), lastSyncAt: 5 }, null, 2)),
    () => put(CLAIM2, '{"changed":true}'),
    () => put(`sync-base/${INDEX}`, "changed"),
    () => put(INDEX, "came back down"),
  ];
  for (const [i, change] of changes.entries()) {
    let after = new Map<string, string>();
    const at = purge(ALL, {
      now: NOW + i,
      beforeRename: () => {
        change();
        after = tree(root);
        for (const path of after.keys()) if (path.endsWith(".tmp")) after.delete(path);
      },
    });
    expect(await at.catch((e: unknown) => e)).toBeInstanceOf(Refused);
    expect(tree(root)).toEqual(after);
    rmSync(join(root, INDEX), { force: true });
  }
});

test("again: queued paths are not queued twice, and a claim left behind is still removed", async () => {
  await purge();
  const before = tree(dir);
  expect(await purge(ALL, { now: NOW + 1 })).toMatchObject({ backup: null, queued: [], removed: [] });
  expect(tree(dir)).toEqual(before);

  // Died after the queue was written and before the file went.
  put(CLAIM, BYTES[CLAIM]!);
  const text = read("sync-state.json");
  expect(await purge(ALL, { now: NOW + 2 })).toMatchObject({ queued: [], removed: [CLAIM] });
  expect(read("sync-state.json")).toBe(text);
  expect(readdirSync(root)).not.toContain(CLAIM);
});

test("the command: usage, dry by default, refusal and write, with their exit codes", async () => {
  const named = ALL.flatMap((p) => ["--path", p]);
  const before = tree(dir);
  for (const args of [[], [root], [root, "--path"], [root, ...named, "--write"], [root, ...named, "--backup-dir", backups]]) {
    expect(run(...args).code).toBe(2);
  }
  const dry = run(root, ...named);
  expect(dry.code).toBe(0);
  expect(dry.err).toContain("Nothing written");
  const no = run(root, ...named, "--path", "settings.json", "--write", "--backup-dir", backups);
  expect(no.code).toBe(1);
  expect(no.err).toContain("settings.json: not one of the three shapes");
  expect(tree(dir)).toEqual(before);

  const yes = run(root, ...named, "--write", "--backup-dir", backups);
  expect(yes.code).toBe(0);
  expect(yes.out).toContain(`No bytes here, so no backup: 2\n  ${ENTRY}\n  ${META}\n`);
  expect(state().purge).toEqual(["prep-b1/chapters/x.md", ...ALL]);
});

// --- what the app does with it ----------------------------------------------

const names = [...ALL, ...Object.keys(LIVE)];

async function makeRemote() {
  const meta = new Map<string, RemoteEntry>();
  const data = new Map<string, Uint8Array>();
  const removed: string[] = [];
  const uploaded: string[] = [];
  let removesLeft = Infinity;
  // The cached ids, which a delete forgets (driveBackend.ts).
  const ids: { held: Record<string, string> } = { held: {} };
  const backend: SyncBackend = {
    async ensureLayout() {},
    // As the Drive listing: names out of range are not in it (driveBackend.ts).
    async listRemote() {
      return Object.fromEntries([...meta].filter(([n]) => !n.startsWith("info-collector-") && !n.startsWith("memory-")));
    },
    async download(name) {
      return data.get(name)!;
    },
    async upload(name, bytes, m) {
      uploaded.push(name);
      data.set(name, bytes);
      meta.set(name, { rev: m.rev, mtime: m.mtime, size: bytes.length, hash: m.hash });
    },
    async remove(name) {
      if ((removesLeft -= 1) < 0) throw new Error("offline");
      removed.push(name);
      delete ids.held[name];
      meta.delete(name);
      data.delete(name);
    },
    async hasBook() {
      return false;
    },
    async uploadBook() {},
    async downloadBook() {
      throw new Error("no books");
    },
    async removeBook() {},
  };
  for (const name of names) {
    const bytes = enc(BYTES[name] ?? LIVE[name] ?? "gone from here");
    data.set(name, bytes);
    meta.set(name, { rev: 3, mtime: 1, size: bytes.length, hash: await contentHash(bytes) });
  }
  return {
    backend,
    ids,
    removed,
    uploaded,
    names: () => [...meta.keys()].sort(),
    failAfter: (n: number) => {
      removesLeft = n;
    },
  };
}

function makeEngine(
  backend: SyncBackend,
  files: Map<string, string>,
  snapshot: Snapshot,
  queue: string[],
  bases = new Map<string, Uint8Array>(),
) {
  const fs: SyncFs = {
    list: async () => [...files].map(([path, t]) => ({ path, mtime: 1, size: enc(t).length })),
    read: async (path) => enc(files.get(path)!),
    write: async (path, b) => {
      files.set(path, new TextDecoder().decode(b));
    },
    stat: async (path) => (files.has(path) ? { mtime: 1, size: enc(files.get(path)!).length } : null),
    remove: async (path) => {
      files.delete(path);
    },
  };
  const base: BaseStore = {
    read: async (path) => bases.get(path) ?? null,
    has: async (path) => bases.has(path),
    write: async (path, b) => {
      bases.set(path, b);
    },
    remove: async (path) => {
      bases.delete(path);
    },
  };
  return new SyncEngine({
    backend,
    fs,
    books: { listHashes: async () => [], has: async () => false, read: async () => enc(""), write: async () => {} },
    booksPolicy: "off",
    base,
    trash: { append: async () => {}, prune: async () => {} },
    snapshot,
    purge: queue,
  });
}

// What the sync range lists here: everything live but the claim.
const inRangeFiles = () => new Map(Object.entries(LIVE).filter(([p]) => !p.startsWith("info-collector-")));
const live = Object.keys(LIVE).sort();

test("the engine drains exactly the named paths, across a lost link and a restart", async () => {
  await putState({ purge: [] });
  await purge();
  const disk = installAppData();
  disk.files.set("sync-state.json", read("sync-state.json"));
  const remote = await makeRemote();
  const files = inRangeFiles();

  let held = await loadState();
  expect(held.purge).toEqual(ALL);
  remote.ids.held = held.drive.fileIds;
  remote.failAfter(2);
  const first = makeEngine(remote.backend, files, held.snapshot, held.purge);
  await first.syncNow();
  expect(first.status().lastError).toContain("delete");
  expect(remote.removed).toEqual([CLAIM, CLAIM2]);
  await saveState(held);

  held = await loadState();
  expect(held.purge).toEqual([INDEX, ENTRY, META]);
  remote.ids.held = held.drive.fileIds;
  remote.failAfter(Infinity);
  const second = makeEngine(remote.backend, files, held.snapshot, held.purge);
  await second.syncNow();
  await saveState(held);

  expect(second.status().lastError).toBeNull();
  expect(remote.removed).toEqual(ALL);
  expect(remote.names()).toEqual(live);
  expect((await loadState()).purge).toEqual([]);
  for (const path of ALL) {
    expect(held.snapshot[path]).toBeUndefined();
    expect(held.drive.fileIds[path]).toBeUndefined();
  }
  await second.syncNow();
  expect(remote.removed).toEqual(ALL);
  expect(remote.uploaded).toEqual([]);
  expect([...files.keys()].sort()).toEqual([...inRangeFiles().keys()].sort());

  // Drained, nothing here knows of the paths with no bytes: named again, they are refused.
  put("sync-state.json", disk.files.get("sync-state.json")!);
  await refuses([ENTRY], "nothing here knows of it");
});

test("another device that still holds an index copy does not publish it again, until it signs in afresh", async () => {
  const remote = await makeRemote();
  await remote.backend.remove(INDEX);
  const files = inRangeFiles().set(INDEX, BYTES[INDEX]!);
  const { snapshot } = (await makeState()) as { snapshot: Snapshot };
  await makeEngine(remote.backend, files, snapshot, []).syncNow();
  expect(remote.uploaded).toEqual([]);
  expect(files.has(INDEX)).toBe(true);
  await makeEngine(remote.backend, files, {}, []).syncNow();
  expect(remote.uploaded).toEqual([INDEX]);
});

test("why an index copy on this disk is refused: the pass that purges it uploads it again", async () => {
  const remote = await makeRemote();
  const { snapshot } = (await makeState()) as { snapshot: Snapshot };
  const files = inRangeFiles().set(INDEX, BYTES[INDEX]!);
  await makeEngine(remote.backend, files, snapshot, [INDEX]).syncNow();
  expect(remote.removed).toEqual([INDEX]);
  expect(remote.uploaded).toEqual([INDEX]);
});
