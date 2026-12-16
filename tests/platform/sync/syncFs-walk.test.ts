// tauriSyncFs.list() against a spied @tauri-apps/plugin-fs.
//
// The scan is the one place in the app where losing every file is silent. walk()
// skips a file it cannot stat, and until this file nothing ran it: a stat that
// answered the wrong shape would have thrown per file, been skipped as "the file
// vanished", and left list() returning an empty array with no error anywhere.
// The pass would then have seen an empty device and asked Drive for everything.
//
// Run: bun test tests/platform/sync/syncFs-walk.test.ts

import { beforeEach, expect, spyOn, test } from "bun:test";
import * as fs from "@tauri-apps/plugin-fs";
import { PALACE } from "../../../src/palace";
import { tauriSyncFs, unseen, worthDescending } from "../../../src/platform/sync/syncFs";

function entry(name: string, isDirectory: boolean): fs.DirEntry {
  return { name, isFile: !isDirectory, isDirectory, isSymlink: false };
}

function info(mtime: Date | null, size: number): fs.FileInfo {
  return {
    isFile: true,
    isDirectory: false,
    isSymlink: false,
    size,
    mtime,
    atime: null,
    birthtime: null,
    readonly: false,
    fileAttributes: null,
    dev: null,
    ino: null,
    mode: null,
    nlink: null,
    uid: null,
    gid: null,
    rdev: null,
    blksize: null,
    blocks: null,
  };
}

// One in-range root file, one in-range file a directory down, one file the walk
// must not descend into, and one (library.json) that disappears between
// readDir and stat.
const TREE: Record<string, fs.DirEntry[]> = {
  ".": [
    entry("topics.json", false),
    entry("library.json", false),
    entry("fulltext-abc.json", false),
    entry("observations", true),
    entry("dream-runs", true),
    entry("prep-abc", true),
  ],
  "observations": [entry("index.json", false)],
  "dream-runs": [entry("4d9f1b0a.json", false), entry("nested", true)],
  "dream-runs/nested": [entry("9999.json", false)],
  "prep-abc": [entry("pdf", true), entry("state.json", false)],
};

const STATS: Record<string, fs.FileInfo> = {
  "topics.json": info(new Date(1_700_000_000_123), 12),
  "observations/index.json": info(new Date(1_700_000_111_000), 34),
  "dream-runs/4d9f1b0a.json": info(new Date(1_700_000_222_000), 258),
  "prep-abc/state.json": info(null, 56),
};

beforeEach(() => {
  spyOn(fs, "readDir").mockImplementation(async (path) => TREE[String(path)] ?? []);
  spyOn(fs, "stat").mockImplementation(async (path) => {
    const found = STATS[String(path)];
    if (!found) throw new Error(`ENOENT: ${String(path)}`);
    return found;
  });
});

test("list returns every in-range file with its mtime in milliseconds", async () => {
  const files = await tauriSyncFs.list();
  expect([...files]).toEqual([
    { path: "topics.json", mtime: 1_700_000_000_123, size: 12 },
    { path: "observations/index.json", mtime: 1_700_000_111_000, size: 34 },
    { path: "dream-runs/4d9f1b0a.json", mtime: 1_700_000_222_000, size: 258 },
    // A host that reports no modification time reads as 0, not as a skip.
    { path: "prep-abc/state.json", mtime: 0, size: 56 },
  ]);
});

test("a file that will not stat is left out of the files and named as unseen", async () => {
  const files = await tauriSyncFs.list();
  expect(files.map((f) => f.path)).not.toContain("library.json");
  expect(files.length).toBe(4);
  expect(files.unreadable).toEqual(["library.json"]);
});

// The scan used to swallow a readDir error and return what it had, which reads
// exactly like a device that holds nothing under that directory.
test("a directory that will not read is named as unseen, and so is the root", async () => {
  spyOn(fs, "readDir").mockImplementation(async (path) => {
    if (String(path) === "observations") throw new Error("EACCES: observations");
    return TREE[String(path)] ?? [];
  });
  const files = await tauriSyncFs.list();
  expect(files.map((f) => f.path)).not.toContain("observations/index.json");
  expect(files.unreadable).toEqual(["library.json", "observations"]);

  spyOn(fs, "readDir").mockImplementation(async () => {
    throw new Error("EIO");
  });
  const none = await tauriSyncFs.list();
  expect(none.length).toBe(0);
  expect(none.unreadable).toEqual([""]);
});

test("unseen covers the path itself, everything under it, and everything under the root", () => {
  expect(unseen(["observations"], "observations/index.json")).toBe(true);
  expect(unseen(["observations"], "observations")).toBe(true);
  expect(unseen(["observations"], "observations-x.json")).toBe(false);
  expect(unseen(["topics.json"], "topics.json")).toBe(true);
  expect(unseen([""], "library.json")).toBe(true);
  expect(unseen([], "library.json")).toBe(false);
});

test("the walk does not descend into a directory that holds no in-range file", async () => {
  await tauriSyncFs.list();
  const asked = (fs.readDir as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(
    (c) => c[0],
  );
  expect(asked).toContain("observations");
  expect(asked).toContain("dream-runs");
  expect(asked).not.toContain("dream-runs/nested");
  expect(asked).not.toContain("prep-abc/pdf");
});

// Every synced kind that lives under a directory must be reachable by the
// walker, or inSyncRange says true while list() never enters its folder
// (the dream-runs/ silent-omission bug).
test("every synced palace sample under a directory is reachable by worthDescending", () => {
  const unreachable: string[] = [];
  for (const row of PALACE) {
    if (row.sync !== "data") continue;
    for (const sample of row.samples) {
      const parts = sample.split("/");
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join("/");
        if (!worthDescending(dir)) {
          unreachable.push(`${row.kind}: ${sample} blocked at ${dir}`);
        }
      }
    }
  }
  expect(unreachable).toEqual([]);
});

test("stat answers null for a file it cannot read", async () => {
  expect(await tauriSyncFs.stat("topics.json")).toEqual({ mtime: 1_700_000_000_123, size: 12 });
  expect(await tauriSyncFs.stat("nothing.json")).toBeNull();
});
