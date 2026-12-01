// A settled conflict copy leaving every device (src/platform/app/settled-copies.ts,
// src/platform/sync/settled-copies.ts, docs/59 §6): two devices, one remote, the
// real merge parking the copy and the real adjudication settling it. What is
// pinned here is as much what must not be deleted as what must. Run: bun test.

import { expect, test } from "bun:test";
import { backfillRecord } from "../../../scripts/adjudicated-copies/record";
import { adjudicate, resolvedByFor } from "../../../src/memory/adjudicate/adjudicate";
import { adjudicationKey, parseConflictPath } from "../../../src/memory/adjudicate/conflicts";
import { ADJUDICATE_KIND } from "../../../src/memory/adjudicate/sweep";
import { parseObservation, serializeObservation } from "../../../src/memory/observations/files";
import { ObservationFileStore, type ObservationFs } from "../../../src/memory/observations/store";
import type { Observation } from "../../../src/memory/observations/types";
import { deriveRunId } from "../../../src/legion/run";
import { contentHash } from "../../../src/platform/app/content-hash";
import { DELETED_BOOKS_FILE, emptyDeletions } from "../../../src/platform/app/deleted-books";
import { settledCopyLine, type SettledCopy } from "../../../src/platform/app/settled-copies";
import type {
  RemoteDuplicate,
  RemoteEntry,
  RemoteState,
  SyncBackend,
} from "../../../src/platform/sync/backend";
import type { BookFs } from "../../../src/platform/sync/books";
import { SyncEngine } from "../../../src/platform/sync/engine";
import type { BaseStore, TrashEntry, TrashJournal } from "../../../src/platform/sync/localStore";
import { conflictCopyPath } from "../../../src/platform/sync/merge";
import type { Scan, SyncFs } from "../../../src/platform/sync/syncFs";
import type { Snapshot } from "../../../src/platform/sync/reconcile";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

function makeRemote() {
  const meta = new Map<string, RemoteEntry>();
  const data = new Map<string, Uint8Array>();
  const ops: string[] = [];
  const duplicates: RemoteDuplicate[] = [];
  // Names whose upload, or whose removal, does not get through.
  const failUpload = new Set<string>();
  const failRemove = new Set<string>();
  const backend: SyncBackend = {
    async ensureLayout() {},
    async listRemote() {
      const out: RemoteState = {};
      for (const [name, entry] of meta) out[name] = { ...entry };
      return out;
    },
    listedDuplicates: () => duplicates,
    async downloadExtra() {
      throw new Error("offline");
    },
    async removeExtra() {},
    async download(name) {
      const b = data.get(name);
      if (!b) throw new Error(`missing ${name}`);
      ops.push(`download ${name}`);
      return b;
    },
    async upload(name, bytes, m) {
      if (failUpload.has(name)) throw new Error("offline");
      ops.push(`upload ${name}`);
      data.set(name, bytes);
      meta.set(name, { rev: m.rev, mtime: m.mtime, size: bytes.length, hash: m.hash });
    },
    async remove(name) {
      if (failRemove.has(name)) throw new Error("offline");
      ops.push(`remove ${name}`);
      data.delete(name);
      meta.delete(name);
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
  return {
    backend,
    meta,
    ops,
    duplicates,
    failUpload,
    failRemove,
    has: (name: string) => meta.has(name),
    text: (name: string) => (data.has(name) ? dec(data.get(name)!) : null),
    async put(name: string, text: string, rev = 1) {
      const bytes = enc(text);
      data.set(name, bytes);
      meta.set(name, { rev, mtime: 1, size: bytes.length, hash: await contentHash(bytes) });
    },
  };
}
type Remote = ReturnType<typeof makeRemote>;

const noBooks: BookFs = {
  async listHashes() {
    return [];
  },
  async has() {
    return false;
  },
  async read() {
    return new Uint8Array();
  },
  async write() {},
};

function makeDevice(remote: Remote) {
  const files = new Map<string, { bytes: Uint8Array; mtime: number }>();
  let clock = 1000;
  const put = (path: string, bytes: Uint8Array) => {
    files.set(path, { bytes, mtime: (clock += 1) });
  };
  const unreadable = new Set<string>();
  const unlisted: string[] = [];
  const sticky = new Set<string>();
  let journalFails = false;
  const syncFs: SyncFs = {
    async list(): Promise<Scan> {
      const out = [...files.entries()].map(([path, f]) => ({
        path,
        mtime: f.mtime,
        size: f.bytes.length,
      }));
      return Object.assign(out, { unreadable: [...unlisted] });
    },
    async read(path) {
      if (unreadable.has(path)) throw new Error(`EIO ${path}`);
      const f = files.get(path);
      if (!f) throw new Error(`enoent ${path}`);
      return f.bytes;
    },
    async write(path, bytes) {
      put(path, bytes);
    },
    async stat(path) {
      const f = files.get(path);
      return f ? { mtime: f.mtime, size: f.bytes.length } : null;
    },
    async remove(path) {
      if (!sticky.has(path)) files.delete(path);
    },
  };
  const bases = new Map<string, Uint8Array>();
  const base: BaseStore = {
    async read(path) {
      return bases.get(path) ?? null;
    },
    async has(path) {
      return bases.has(path);
    },
    async write(path, bytes) {
      bases.set(path, bytes);
    },
    async remove(path) {
      bases.delete(path);
    },
  };
  const trashed: TrashEntry[] = [];
  const trash: TrashJournal = {
    async append(entries) {
      if (journalFails) throw new Error("disk full");
      trashed.push(...entries);
    },
    async prune() {},
  };
  // What the domain side sees of the same disk.
  const textFs: ObservationFs = {
    async read(path) {
      const f = files.get(path);
      return f ? dec(f.bytes) : null;
    },
    async write(path, content) {
      put(path, enc(content));
    },
    async remove(path) {
      files.delete(path);
    },
    async listDir(dir) {
      return [...files.keys()]
        .filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/"))
        .map((p) => p.slice(dir.length + 1));
    },
  };

  let snapshot: Snapshot = {};
  let engine = boot();
  function boot() {
    return new SyncEngine({
      backend: remote.backend,
      fs: syncFs,
      books: noBooks,
      booksPolicy: "off",
      base,
      trash,
      snapshot,
    });
  }

  const text = (p: string) => (files.has(p) ? dec(files.get(p)!.bytes) : null);
  return {
    unreadable,
    unlisted,
    sticky,
    trashed,
    bases,
    textFs,
    store: new ObservationFileStore(textFs, () => Date.parse("2026-12-01T00:00:00Z")),
    setJournalFails: (fails: boolean) => {
      journalFails = fails;
    },
    sync: () => engine.syncNow(),
    error: () => engine.status().lastError,
    snapshot: () => snapshot,
    // A build that does not know the line skips it and keeps the file.
    asOldBuild() {
      (engine as unknown as Record<string, unknown>).deletionLog = async () => ({
        deletions: emptyDeletions(),
        settled: [],
      });
    },
    // Signing out and in again: the snapshot and the bases go, the files stay.
    signInAgain() {
      snapshot = {};
      bases.clear();
      engine = boot();
    },
    has: (p: string) => files.has(p),
    text,
    put: (p: string, s: string) => put(p, enc(s)),
    remove: (p: string) => files.delete(p),
    copies: () => [...files.keys()].filter((p) => p.includes(".conflict-")).sort(),
    log(record: SettledCopy) {
      put(DELETED_BOOKS_FILE, enc(`${text(DELETED_BOOKS_FILE) ?? ""}${settledCopyLine(record)}\n`));
    },
  };
}
type Device = ReturnType<typeof makeDevice>;

async function settle(...devices: Device[]): Promise<void> {
  for (let i = 0; i < 4; i += 1) for (const d of devices) await d.sync();
}

const ID = "m-0123456789abcdef";
const KEPT = `observations/${ID}.md`;

function obs(body: string, over: Partial<Observation> = {}): string {
  return serializeObservation({
    id: ID,
    type: "belief",
    summary: "A summary",
    body,
    created: "2026-09-01",
    updated: "2026-09-02",
    anchors: { annotationIds: [], messageIds: [] },
    ...over,
  });
}

/** Two devices in sync on one observation, and the copy a real conflict parks. */
async function inConflict() {
  const remote = makeRemote();
  const A = makeDevice(remote);
  const B = makeDevice(remote);
  A.put(KEPT, obs("The base body."));
  A.put("settings.json", "{}");
  await settle(A, B);
  const copy = await clash(remote, A, B, "What A says.", "What B says.");
  return { remote, A, B, copy };
}

/** Both edit the observation before either syncs. Answers the copy that is parked. */
async function clash(remote: Remote, A: Device, B: Device, a: string, b: string): Promise<string> {
  const before = new Set([...A.copies(), ...B.copies()]);
  const edit = (d: Device, body: string) => {
    const entry = parseObservation(d.text(KEPT)!)!;
    d.put(KEPT, serializeObservation({ ...entry, body }));
  };
  edit(A, a);
  edit(B, b);
  await settle(A, B);
  const parked = A.copies().filter((p) => !before.has(p));
  expect(parked).toHaveLength(1);
  expect(B.copies()).toEqual(A.copies());
  expect(remote.has(parked[0]!)).toBe(true);
  return parked[0]!;
}

/** Settle one copy on one device, as the worker does. */
async function adjudicateOn(d: Device, copy: string, body: string): Promise<string> {
  const conflict = parseConflictPath(copy)!;
  const runId = await deriveRunId(ADJUDICATE_KIND, adjudicationKey(conflict));
  const outcome = await adjudicate(conflict, runId, {
    fs: d.textFs,
    observations: d.store,
    serializeObservation,
    callModel: async () => JSON.stringify({ confident: true, summary: "Both", body }),
    recordSettled: async (record) => d.log({ ...record, at: "2026-12-01T00:00:00.000Z" }),
  });
  expect(outcome.status).toBe("resolved");
  return resolvedByFor(runId);
}

const last = <T>(list: readonly T[]): T => list[list.length - 1]!;
const recordOf = (d: Device) => JSON.parse(last(d.text(DELETED_BOOKS_FILE)!.trim().split("\n")));

// --- the point of it ----------------------------------------------------------

test("A adjudicates: the copy leaves the remote and B, B has the kept version, the bytes are in the trash", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "What A says. What B says.");
  const settledText = A.text(KEPT)!;
  expect(A.has(copy)).toBe(false);
  await settle(A, B);

  expect(remote.has(copy)).toBe(false);
  expect(B.has(copy)).toBe(false);
  expect(B.text(KEPT)).toBe(settledText);
  expect(remote.text(KEPT)).toBe(settledText);
  const journalled = [...A.trashed, ...B.trashed];
  expect(journalled.length).toBeGreaterThan(0);
  for (const entry of journalled) {
    expect(entry.path).toBe(copy);
    expect(entry.record).toBe(parked);
  }
  expect(B.trashed.map((t) => t.path)).toEqual([copy]);
  // Neither device remembers it: not in the snapshot, not among the bases.
  for (const d of [A, B]) {
    expect(d.snapshot()[copy]).toBeUndefined();
    expect(d.bases.has(copy)).toBe(false);
    expect(d.error()).toBeNull();
  }
  // And that is the end of it.
  const before = remote.ops.length;
  await settle(A, B);
  expect(remote.ops.length).toBe(before);
});

test("the device that settled it is the only one left: the remote's bytes are journalled before they go", async () => {
  const { remote, A, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "Both.");
  await settle(A);
  expect(remote.has(copy)).toBe(false);
  expect(A.trashed.map((t) => [t.path, t.record])).toEqual([[copy, parked]]);
});

test("a device that finds it gone from both sides forgets it, and can be given it again", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "Both.");
  await A.sync();
  // B is the one that takes it out of the remote.
  await B.sync();
  await B.sync();
  expect(remote.has(copy)).toBe(false);
  expect(A.snapshot()[copy]).toBeDefined();
  await A.sync();
  expect(A.snapshot()[copy]).toBeUndefined();
  expect(A.bases.has(copy)).toBe(false);
  // Parked again beside a file that does not hold it, at the rev A once knew.
  B.put(KEPT, obs("Written from nothing."));
  B.put(copy, parked);
  await settle(B, A);
  expect(A.text(copy)).toBe(parked);
});

// --- the order ------------------------------------------------------------------

test("the copy is not purged from the remote before the kept version is there", async () => {
  const { remote, A, B, copy } = await inConflict();
  remote.failUpload.add(KEPT);
  await adjudicateOn(A, copy, "Both.");
  await settle(A);
  // The log is up and the file is not.
  expect(remote.text(DELETED_BOOKS_FILE)).toContain(copy);
  expect(remote.has(copy)).toBe(true);

  // B has been told, and does not have the kept version to go with it.
  await settle(B);
  expect(B.text(DELETED_BOOKS_FILE)).toContain(copy);
  expect(B.has(copy)).toBe(true);
  expect(remote.has(copy)).toBe(true);
  expect(B.trashed).toEqual([]);

  remote.failUpload.clear();
  const from = remote.ops.length;
  await settle(A, B);
  const ops = remote.ops.slice(from);
  expect(ops.indexOf(`upload ${KEPT}`)).toBeGreaterThanOrEqual(0);
  expect(ops.indexOf(`remove ${copy}`)).toBeGreaterThan(ops.indexOf(`upload ${KEPT}`));
  expect(B.has(copy)).toBe(false);
  expect(B.text(KEPT)).toBe(A.text(KEPT)!);
});

test("the kept version arriving before the line deletes nothing until the line does", async () => {
  const { remote, A, B, copy } = await inConflict();
  remote.failUpload.add(DELETED_BOOKS_FILE);
  await adjudicateOn(A, copy, "Both.");
  await A.sync();
  await settle(B);
  expect(B.text(KEPT)).toBe(A.text(KEPT)!);
  expect(B.has(copy)).toBe(true);
  remote.failUpload.clear();
  await settle(A, B);
  expect(B.has(copy)).toBe(false);
});

test("edited again before a slow device saw it, the kept version is still recognised", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  await A.store.update(ID, { body: "Both, and what a later pass added." });
  await settle(A);
  expect(remote.has(copy)).toBe(false);
  await settle(B);
  expect(B.has(copy)).toBe(false);
  expect(B.text(KEPT)).toContain("a later pass added");
});

// --- two devices settling -------------------------------------------------------

test("two devices adjudicate the same copy: it goes, and whatever lost is kept beside the file", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "A's reading of both.");
  await adjudicateOn(B, copy, "B's reading of both.");
  await settle(A, B);

  expect(A.text(KEPT)).toBe(B.text(KEPT)!);
  expect(remote.has(copy)).toBe(false);
  expect(A.has(copy)).toBe(false);
  expect(B.has(copy)).toBe(false);
  expect([...A.trashed, ...B.trashed].some((t) => t.path === copy && t.record === parked)).toBe(true);
  // Both readings are still somewhere: one in the file, the other parked.
  expect(A.copies()).toHaveLength(1);
  expect(A.copies()).toEqual(B.copies());
  const all = `${A.text(KEPT)}${A.text(A.copies()[0]!)}`;
  expect(all).toContain("A's reading of both.");
  expect(all).toContain("B's reading of both.");
  // The new copy has no line of its own, and stays.
  await settle(A, B);
  expect(remote.has(A.copies()[0]!)).toBe(true);
});

test("two copies of one observation settled before any pass: the second's mark vouches for the first", async () => {
  const { remote, A, B, copy } = await inConflict();
  const second = await clash(remote, A, B, "A, once more.", "B, once more.");
  await adjudicateOn(A, copy, "First settled.");
  await adjudicateOn(A, second, "Both settled.");
  // Only one mark is left in the file, and the first one's bytes never reached the remote.
  expect(A.text(KEPT)!.match(/^resolvedBy:/gm)).toHaveLength(1);
  await settle(A, B);
  for (const d of [A, B]) expect(d.copies()).toEqual([]);
  expect(remote.has(copy)).toBe(false);
  expect(remote.has(second)).toBe(false);
  expect(B.trashed.map((t) => t.path).sort()).toEqual([copy, second].sort());
});

test("another conflict of the same observation is not this line's to delete", async () => {
  const { remote, A, B, copy } = await inConflict();
  const second = await clash(remote, A, B, "A, once more.", "B, once more.");
  await adjudicateOn(A, copy, "First settled.");
  await settle(A, B);
  for (const d of [A, B]) expect(d.copies()).toEqual([second]);
  expect(remote.has(second)).toBe(true);
});

// --- a slow device ----------------------------------------------------------------

test("offline for weeks, nothing of the run left anywhere: the line is still there and the copy goes", async () => {
  const { remote, A, B, copy } = await inConflict();
  const by = await adjudicateOn(A, copy, "Both.");
  // The run folded and its file was collected long before B came back: no
  // legion/ path exists in this test at all. The observation moved on too.
  await settle(A);
  for (const day of ["One.", "Two.", "Three."]) {
    await A.store.update(ID, { body: `Both. ${day}` });
    await settle(A);
  }
  expect([...remote.meta.keys()].filter((p) => p.startsWith("legion/"))).toEqual([]);
  await settle(B);
  expect(B.has(copy)).toBe(false);
  expect(B.trashed.map((t) => t.path)).toEqual([copy]);
  expect(B.text(KEPT)).toContain(`resolvedBy: ${by}`);
  expect(B.text(KEPT)).toContain("Three.");
});

test("offline with an edit of its own that merges cleanly: the copy goes and the edit stays", async () => {
  const remote = makeRemote();
  const A = makeDevice(remote);
  const B = makeDevice(remote);
  A.put(KEPT, obs("Line one.\n\nLine two.\n\nLine three.\n\nLine four."));
  await settle(A, B);
  const copy = await clash(remote, A, B, "A's one.\n\nLine two.\n\nLine three.\n\nLine four.", "B's one.\n\nLine two.\n\nLine three.\n\nLine four.");
  await adjudicateOn(A, copy, "Settled one.\n\nLine two.\n\nLine three.\n\nLine four.");
  B.put(KEPT, B.text(KEPT)!.replace("Line four.", "Line four, as B has it."));
  await settle(A);
  await settle(B, A);
  expect(B.text(KEPT)).toContain("Settled one.");
  expect(B.text(KEPT)).toContain("Line four, as B has it.");
  expect(A.copies()).toEqual([]);
  expect(B.copies()).toEqual([]);
});

test("offline with an edit that contests it: nothing that was settled is lost, whichever side wins", async () => {
  for (const mine of ["B went its own way.", "Something else B wrote.", "A third thing.", "And a fourth."]) {
    const { A, B, copy, remote } = await inConflict();
    const parked = A.text(copy)!;
    await adjudicateOn(A, copy, "Both, settled.");
    const entry = parseObservation(B.text(KEPT)!)!;
    B.put(KEPT, serializeObservation({ ...entry, summary: "B's summary", body: mine, updated: "2026-09-20" }));
    await settle(A);
    await settle(B, A);
    const everything = [...A.copies(), KEPT].map((p) => A.text(p)).join("\n");
    // What was settled is in the file or parked beside it, and so is B's edit.
    expect(everything).toContain("Both, settled.");
    expect(everything).toContain(mine);
    // The copy itself is on disk, in the remote, or in a journal.
    const kept =
      [A.text(copy), B.text(copy), remote.text(copy)].includes(parked) ||
      [...A.trashed, ...B.trashed].some((t) => t.path === copy && t.record === parked);
    expect(kept).toBe(true);
    // A device whose file does not hold the settling has not lost its copy to it.
    if (!B.text(KEPT)!.includes("resolvedBy:")) {
      expect(B.text(copy)).toBe(parked);
      expect(B.trashed).toEqual([]);
    }
  }
});

// --- an older build on the other side -----------------------------------------------

test("an older build keeps its copy, keeps the line, and does not bring the copy back", async () => {
  const { remote, A, B, copy } = await inConflict();
  B.asOldBuild();
  await adjudicateOn(A, copy, "Both.");
  await settle(A, B);
  expect(remote.has(copy)).toBe(false);
  expect(B.has(copy)).toBe(true);
  expect(B.text(KEPT)).toBe(A.text(KEPT)!);
  expect(B.text(DELETED_BOOKS_FILE)).toBe(A.text(DELETED_BOOKS_FILE)!);
  const before = remote.ops.length;
  await settle(A, B);
  expect(remote.ops.length).toBe(before);
});

test("an older build that publishes its copy again is answered once, not fought with", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  B.asOldBuild();
  await adjudicateOn(A, copy, "Both.");
  await settle(A, B);

  B.signInAgain();
  B.asOldBuild();
  await B.sync();
  expect(remote.text(copy)).toBe(parked);
  await A.sync();
  expect(remote.has(copy)).toBe(false);
  expect(A.has(copy)).toBe(false);
  expect(last(A.trashed)).toMatchObject({ path: copy, record: parked });
  const before = remote.ops.length;
  await settle(B, A);
  expect(remote.ops.length).toBe(before);
  expect(B.text(copy)).toBe(parked);

  // Upgraded, it takes its own copy away.
  B.signInAgain();
  await settle(B, A);
  expect(B.has(copy)).toBe(false);
  expect(remote.has(copy)).toBe(false);
  expect(B.trashed.map((t) => t.record)).toEqual([parked]);
});

// --- the same copy again ------------------------------------------------------------

test("the same bytes parked again beside a file that holds them: gone again", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "Both.");
  await settle(A, B);
  B.put(copy, parked);
  await settle(B, A);
  expect(B.has(copy)).toBe(false);
  expect(remote.has(copy)).toBe(false);
  expect(last(B.trashed)).toMatchObject({ path: copy, record: parked });
});

test("the same bytes parked again beside a file that does not hold them: a new conflict, left alone", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  await adjudicateOn(A, copy, "Both.");
  await settle(A, B);
  // The file was replaced by one no settling wrote.
  B.put(KEPT, obs("Written from nothing."));
  B.put(copy, parked);
  await settle(B, A);
  for (const d of [A, B]) expect(d.text(copy)).toBe(parked);
  expect(remote.text(copy)).toBe(parked);
});

// --- bytes that do not match -----------------------------------------------------------

test("other bytes at the copy's path are another copy, here and in the remote", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  // B's copy is not the one that was settled.
  B.put(copy, "somebody's own words\n");
  await settle(A);
  await settle(B, A);
  expect(B.text(copy)).toBe("somebody's own words\n");
  expect(remote.text(copy)).toBe("somebody's own words\n");
  expect(B.trashed).toEqual([]);
});

test("a remote copy whose hash is not known, or is another, is left alone with the local one", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  const entry = remote.meta.get(copy)!;
  const { hash: _hash, ...unhashed } = entry;
  remote.meta.set(copy, unhashed);
  await settle(A, B);
  expect(remote.has(copy)).toBe(true);
  expect(B.has(copy)).toBe(true);
  expect([...A.trashed, ...B.trashed]).toEqual([]);

  remote.meta.set(copy, { ...entry, hash: "0".repeat(32) });
  await A.sync();
  expect(remote.has(copy)).toBe(true);
});

test("a remote whose bytes are not what its listing says is not deleted", async () => {
  const { remote, A, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  const entry = remote.meta.get(copy)!;
  await remote.put(copy, "not those bytes\n", entry.rev);
  remote.meta.set(copy, entry);
  await settle(A);
  expect(remote.text(copy)).toBe("not those bytes\n");
  expect(A.trashed).toEqual([]);
});

test("a name the listing found twice is left for a pass that finds it once", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  remote.duplicates.push({ name: copy, extras: ["x"] });
  await settle(A, B);
  expect(remote.has(copy)).toBe(true);
  expect(B.has(copy)).toBe(true);
  remote.duplicates.length = 0;
  await settle(A, B);
  expect(remote.has(copy)).toBe(false);
  expect(B.has(copy)).toBe(false);
});

test("a file this device no longer has says nothing about its copy", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  A.remove(KEPT);
  B.remove(KEPT);
  await settle(A, B);
  expect(remote.has(copy)).toBe(true);
  expect(B.has(copy)).toBe(true);
});

// --- a pass that does not get through -----------------------------------------------------

test("a remote delete that fails is finished by a later pass", async () => {
  const { remote, A, B, copy } = await inConflict();
  remote.failRemove.add(copy);
  await adjudicateOn(A, copy, "Both.");
  await settle(A, B);
  expect(remote.has(copy)).toBe(true);
  expect(B.has(copy)).toBe(false);
  expect(B.trashed.length).toBeGreaterThan(0);
  expect(B.error()).not.toBeNull();
  remote.failRemove.clear();
  await settle(B, A);
  expect(remote.has(copy)).toBe(false);
  expect(B.error()).toBeNull();
});

test("a journal that will not write stops the delete on both sides", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  A.setJournalFails(true);
  B.setJournalFails(true);
  await settle(A, B);
  expect(remote.has(copy)).toBe(true);
  expect(B.has(copy)).toBe(true);
  B.setJournalFails(false);
  await settle(B);
  expect(remote.has(copy)).toBe(false);
  expect(B.has(copy)).toBe(false);
});

test("a local copy that will not go keeps its remote", async () => {
  const { remote, A, B, copy } = await inConflict();
  B.sticky.add(copy);
  await adjudicateOn(A, copy, "Both.");
  remote.failRemove.add(copy);
  await settle(A);
  remote.failRemove.clear();
  await settle(B);
  expect(B.has(copy)).toBe(true);
  expect(remote.has(copy)).toBe(true);
});

test("a scan that could not see everything, and files that will not read, delete nothing", async () => {
  const { remote, A, B, copy } = await inConflict();
  remote.failRemove.add(copy);
  await adjudicateOn(A, copy, "Both.");
  await settle(A);
  await B.sync();
  expect(B.text(KEPT)).toBe(A.text(KEPT)!);
  remote.failRemove.clear();

  B.unlisted.push("prep-x");
  await B.sync();
  B.unlisted.length = 0;
  for (const path of [copy, KEPT]) {
    B.unreadable.add(path);
    await B.sync();
    B.unreadable.clear();
  }
  expect(B.has(copy)).toBe(true);
  expect(remote.has(copy)).toBe(true);
  expect(B.trashed).toEqual([]);

  // The log itself: a process that has to read it and cannot knows of no line.
  B.signInAgain();
  B.unreadable.add(DELETED_BOOKS_FILE);
  await settle(B);
  expect(B.has(copy)).toBe(true);
  expect(remote.has(copy)).toBe(true);
  B.unreadable.clear();
  await settle(B);
  expect(B.has(copy)).toBe(false);
  expect(remote.has(copy)).toBe(false);
});

// --- what was settled before this ------------------------------------------------------------

test("upgrading deletes nothing: a copy adjudicated in the past has no line and stays everywhere", async () => {
  const { remote, A, B, copy } = await inConflict();
  // What an earlier build left: the kept version with its resolvedBy, the local
  // copy gone, the remote and the other device still holding it.
  const conflict = parseConflictPath(copy)!;
  const runId = await deriveRunId(ADJUDICATE_KIND, adjudicationKey(conflict));
  await A.store.resolveConflict(copy, { summary: "Both", body: "Both." }, resolvedByFor(runId));
  expect(A.has(copy)).toBe(false);
  await settle(A, B);
  A.signInAgain();
  await settle(A, B);
  expect(B.has(copy)).toBe(true);
  expect(remote.has(copy)).toBe(true);
  expect([...A.trashed, ...B.trashed]).toEqual([]);
});

test("a line that names anything but a conflict copy deletes nothing", async () => {
  const { remote, A, B, copy } = await inConflict();
  await adjudicateOn(A, copy, "Both.");
  const line = recordOf(A);
  const settingsHash = await contentHash(enc("{}"));
  for (const id of ["settings.json", KEPT, "library.json"]) {
    A.put(
      DELETED_BOOKS_FILE,
      `${A.text(DELETED_BOOKS_FILE)}${JSON.stringify({ ...line, id, hash: settingsHash, into: { hash: settingsHash } })}\n`,
    );
  }
  await settle(A, B);
  for (const d of [A, B]) {
    expect(d.text("settings.json")).toBe("{}");
    expect(d.has(KEPT)).toBe(true);
  }
  expect(remote.has("settings.json")).toBe(true);
});

test("a whole-file kind is recognised by the bytes that were written, and only by those", async () => {
  const remote = makeRemote();
  const A = makeDevice(remote);
  const B = makeDevice(remote);
  const note = "prep-deadbeef/paper.md";
  A.put(note, "one\n");
  await settle(A, B);
  A.put(note, "A's note\n");
  B.put(note, "B's note\n");
  await settle(A, B);
  const [copy] = A.copies();
  expect(copy).toBe(conflictCopyPath(note, enc(A.text(copy!)!)));
  const conflict = parseConflictPath(copy!)!;
  await adjudicate(conflict, "r-1", {
    fs: A.textFs,
    observations: A.store,
    serializeObservation,
    callModel: async () => JSON.stringify({ confident: true, text: "Both notes" }),
    recordSettled: async (record) => A.log({ ...record, at: "" }),
  });
  // Rewritten by a later pass before anything synced: no device can tell it
  // holds the copy, so every copy stays where it is.
  const settledText = A.text(note)!;
  A.put(note, "A rewritten note\n");
  await settle(A, B);
  expect(remote.has(copy!)).toBe(true);
  expect(B.has(copy!)).toBe(true);
  A.put(note, settledText);
  await settle(A, B);
  expect(remote.has(copy!)).toBe(false);
  expect(B.has(copy!)).toBe(false);
});

// --- and recorded for it afterwards (scripts/adjudicated-copies-record.ts) ---------------------

// What an earlier build left behind on the device that settled the copy: the
// kept file with its mark, the copy gone here, no line anywhere.
async function settledUnrecorded(d: Device, copy: string): Promise<string> {
  const runId = await deriveRunId(ADJUDICATE_KIND, adjudicationKey(parseConflictPath(copy)!));
  await d.store.resolveConflict(copy, { summary: "Both", body: "Both." }, resolvedByFor(runId));
  expect(d.has(copy)).toBe(false);
  expect(d.has(DELETED_BOOKS_FILE)).toBe(false);
  return resolvedByFor(runId);
}

async function backfill(d: Device, copy: string, parked: string, resolvedBy: string): Promise<void> {
  d.log(
    await backfillRecord({
      copy,
      hash: await contentHash(enc(parked)),
      kept: d.text(KEPT)!,
      resolvedBy,
      settledAt: Date.parse("2026-09-26T12:00:00Z"),
    }),
  );
}

// A migration rewrote the copy after it was named: the digest in the name is of
// bytes nothing holds any more.
async function migrate(copy: string, A: Device, B: Device): Promise<void> {
  A.put(copy, A.text(copy)!.replace("summary: A summary", "summary: A summary, rewritten"));
  await settle(A, B);
  expect(conflictCopyPath(KEPT, enc(A.text(copy)!))).not.toBe(copy);
  expect(B.text(copy)).toBe(A.text(copy)!);
}

test("recorded afterwards: a copy that is only in the remote goes, journalled first, whatever its name says", async () => {
  for (const migrated of [false, true]) {
    const { remote, A, B, copy } = await inConflict();
    if (migrated) await migrate(copy, A, B);
    const parked = A.text(copy)!;
    const by = await settledUnrecorded(A, copy);
    B.remove(copy);
    await settle(A, B);
    expect([A.has(copy), B.has(copy), remote.has(copy)]).toEqual([false, false, true]);

    await backfill(A, copy, parked, by);
    await A.sync();
    expect(remote.has(copy)).toBe(false);
    expect(A.trashed.map((t) => [t.path, t.record])).toEqual([[copy, parked]]);
    await settle(B, A);
    for (const d of [A, B]) {
      expect(d.copies()).toEqual([]);
      expect(d.snapshot()[copy]).toBeUndefined();
      expect(d.error()).toBeNull();
    }
    const before = remote.ops.length;
    await settle(A, B);
    expect(remote.ops.length).toBe(before);
  }
});

test("recorded afterwards: a copy that is only on another device goes when that device syncs", async () => {
  for (const migrated of [false, true]) {
    const { remote, A, B, copy } = await inConflict();
    if (migrated) await migrate(copy, A, B);
    const parked = A.text(copy)!;
    const by = await settledUnrecorded(A, copy);
    await settle(A);
    await remote.backend.remove(copy);
    await backfill(A, copy, parked, by);
    await settle(A);
    expect(A.trashed).toEqual([]);
    expect(B.text(copy)).toBe(parked);

    // B has been away since before the copy was settled.
    const from = remote.ops.length;
    await settle(B, A);
    expect([A.has(copy), B.has(copy), remote.has(copy)]).toEqual([false, false, false]);
    expect(B.text(KEPT)).toContain(`resolvedBy: ${by}`);
    expect(B.trashed.map((t) => [t.path, t.record])).toEqual([[copy, parked]]);
    expect(remote.ops.slice(from).filter((op) => op.endsWith(copy))).toEqual([]);
    const before = remote.ops.length;
    await settle(A, B);
    expect(remote.ops.length).toBe(before);
  }
});

test("recorded afterwards: signed in again, a device that is the only one with the copy is answered too", async () => {
  const { remote, A, B, copy } = await inConflict();
  const parked = A.text(copy)!;
  const by = await settledUnrecorded(A, copy);
  await settle(A, B);
  await remote.backend.remove(copy);
  await backfill(A, copy, parked, by);
  await settle(A);
  B.signInAgain();
  await settle(B, A);
  expect([A.has(copy), B.has(copy), remote.has(copy)]).toEqual([false, false, false]);
  expect(B.trashed.map((t) => [t.path, t.record])).toEqual([[copy, parked]]);
});

test("recorded afterwards: a peer whose kept file was edited later and still carries the mark", async () => {
  for (const order of ["A first", "B first"]) {
    const { remote, A, B, copy } = await inConflict();
    const parked = A.text(copy)!;
    const by = await settledUnrecorded(A, copy);
    await settle(A, B);
    expect(B.text(copy)).toBe(parked);
    await B.store.update(ID, { body: "Both, and what B learned later." });
    await backfill(A, copy, parked, by);
    await settle(...(order === "A first" ? [A, B] : [B, A]));
    await settle(A, B);
    expect([A.has(copy), B.has(copy), remote.has(copy)]).toEqual([false, false, false]);
    expect(A.text(KEPT)).toContain("what B learned later");
    expect(B.text(KEPT)).toBe(A.text(KEPT)!);
    expect(B.trashed.map((t) => [t.path, t.record])).toEqual([[copy, parked]]);
  }
});

test("recorded afterwards: a peer holding other bytes at the same name keeps them", async () => {
  for (const order of ["A first", "B first"]) {
    const { remote, A, B, copy } = await inConflict();
    const parked = A.text(copy)!;
    const by = await settledUnrecorded(A, copy);
    await settle(A, B);
    const own = `${parked}\nB's own bytes.\n`;
    B.put(copy, own);
    await backfill(A, copy, parked, by);
    await settle(...(order === "A first" ? [A, B] : [B, A]));
    await settle(A, B);
    expect(B.text(copy)).toBe(own);
    expect(remote.text(copy)).toBe(own);
    expect(B.trashed).toEqual([]);
    for (const t of A.trashed) expect(t.record).toBe(parked);
  }
});

test("recorded afterwards: a peer that never let go of the bytes the copy was named for keeps them", async () => {
  const { remote, A, B, copy } = await inConflict();
  const named = B.text(copy)!;
  // The remote and A moved on to the migrated bytes; B has synced nothing since.
  A.put(copy, named.replace("summary: A summary", "summary: A summary, rewritten"));
  await settle(A);
  const parked = A.text(copy)!;
  const by = await settledUnrecorded(A, copy);
  await settle(A);
  await backfill(A, copy, parked, by);
  await settle(A);
  expect(remote.has(copy)).toBe(false);
  await settle(B, A);
  expect(B.text(copy)).toBe(named);
  expect(B.trashed).toEqual([]);
});

test("recorded afterwards: a peer whose kept file has neither the mark nor the bytes keeps its copy", async () => {
  for (const order of ["A first", "B first"]) {
    const { remote, A, B, copy } = await inConflict();
    const parked = A.text(copy)!;
    const by = await settledUnrecorded(A, copy);
    await settle(A, B);
    B.put(KEPT, obs("Written from nothing."));
    await backfill(A, copy, parked, by);
    await settle(...(order === "A first" ? [A, B] : [B, A]));
    await settle(A, B);
    expect(B.text(copy)).toBe(parked);
    expect(B.trashed).toEqual([]);
    // Told by B first, the remote's kept file vouches for nothing.
    if (order === "B first") {
      expect(remote.text(copy)).toBe(parked);
      expect(A.trashed).toEqual([]);
    }
  }
});

test("recorded afterwards: another copy of the same observation stays everywhere", async () => {
  const { remote, A, B, copy } = await inConflict();
  const second = await clash(remote, A, B, "A, once more.", "B, once more.");
  const parked = A.text(copy)!;
  const other = A.text(second)!;
  const by = await settledUnrecorded(A, copy);
  await settle(A, B);
  await backfill(A, copy, parked, by);
  await settle(A, B);
  expect([A.has(copy), B.has(copy), remote.has(copy)]).toEqual([false, false, false]);
  expect([A.text(second), B.text(second), remote.text(second)]).toEqual([other, other, other]);
});
