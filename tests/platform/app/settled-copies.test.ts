// The line a settled conflict copy leaves in the deletion log
// (src/platform/app/settled-copies.ts), and which file it recognises.

import { beforeEach, expect, test } from "bun:test";
import {
  DELETED_BOOKS_FILE,
  effectiveDeletions,
  parseTombstones,
  recordDeletion,
} from "../../../src/platform/app/deleted-books";
import {
  isSettledInto,
  keptPathOf,
  parseSettledCopies,
  recordSettledCopy,
  settledCopyLine,
  type SettledCopy,
} from "../../../src/platform/app/settled-copies";
import { settledCopies } from "../../../src/platform/sync/settled-copies";
import { contentHash } from "../../../src/platform/app/content-hash";
import { mergeFile } from "../../../src/platform/sync/merge";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";

let disk: FakeDisk;
beforeEach(() => {
  disk = installAppData();
});

const h = (c: string) => c.repeat(32);
const COPY = "observations/m-0123456789abcdef.conflict-1a2b3c4d.md";
const OTHER = "observations/m-0123456789abcdef.conflict-99999999.md";
const KEPT = "observations/m-0123456789abcdef.md";
const RECORD: SettledCopy = {
  copy: COPY,
  hash: h("a"),
  into: { hash: h("b"), mark: "resolvedBy: legion/r-1" },
  after: { hash: h("c"), marks: [] },
  at: "2026-12-01T00:00:00.000Z",
};
const { at: _at, ...UNDATED } = RECORD;

test("a copy's name says which file it was parked beside, and nothing else does", () => {
  expect(keptPathOf(COPY)).toBe(KEPT);
  expect(keptPathOf("prep-x/chapters/c1.conflict-00ff.md")).toBe("prep-x/chapters/c1.md");
  expect(keptPathOf(KEPT)).toBeNull();
  expect(keptPathOf("library.json")).toBeNull();
  // A copy of a copy is not a thing sync makes.
  expect(keptPathOf("a.conflict-1.conflict-2.md")).toBeNull();
});

test("a line reads back as what was written, and an incomplete one is not a deletion", () => {
  expect(parseSettledCopies(`${settledCopyLine(RECORD)}\n`)).toEqual([RECORD]);
  const line = JSON.parse(settledCopyLine(RECORD)) as Record<string, unknown>;
  const broken: unknown[] = [
    { ...line, op: "revive" },
    { ...line, id: "library.json" },
    { ...line, id: KEPT },
    { ...line, hash: "abc" },
    { ...line, hash: undefined },
    { ...line, into: undefined },
    { ...line, into: { hash: "x" } },
    { ...line, into: { hash: h("b"), mark: "" } },
    { ...line, into: { hash: h("b"), mark: "a\nb" } },
    { ...line, after: undefined },
    { ...line, after: { hash: h("c"), marks: ["ok", 1] } },
    { ...line, after: { hash: h("c") } },
  ];
  const text = broken.map((b) => JSON.stringify(b)).join("\n");
  expect(parseSettledCopies(`${text}\n{"kind":"conflict-copy"\nnot json conflict-copy\n`)).toEqual([]);
});

test("a reader of the other kinds skips the line, and a merge of two logs keeps it", () => {
  const line = `${settledCopyLine(RECORD)}\n`;
  const book = `{"bookId":"h1","at":"2026-09-01"}\n`;
  expect(parseTombstones(line + book)).toEqual([
    { kind: "book", id: "h1", op: "delete", at: "2026-09-01" },
  ]);
  expect([...effectiveDeletions(line).book]).toEqual([]);
  const enc = (s: string) => new TextEncoder().encode(s);
  const merged = mergeFile({
    path: DELETED_BOOKS_FILE,
    base: enc(""),
    local: enc(line),
    remote: enc(book),
  });
  expect(parseSettledCopies(new TextDecoder().decode(merged.merged))).toEqual([RECORD]);
});

test("the file that was written is recognised by its bytes or by its mark, and no other is", () => {
  const is = (kept: { hash: string; text: string }, hash = RECORD.hash, copy = COPY) =>
    isSettledInto([RECORD], copy, hash, kept);
  expect(is({ hash: h("b"), text: "anything" })).toBe(true);
  expect(is({ hash: h("9"), text: "---\nid: x\nresolvedBy: legion/r-1\n---\n\nLater.\n" })).toBe(true);
  expect(is({ hash: h("9"), text: "no mark" })).toBe(false);
  // A whole line, not a mention of one.
  expect(is({ hash: h("9"), text: "it says resolvedBy: legion/r-1 here" })).toBe(false);
  expect(is({ hash: h("9"), text: "resolvedBy: legion/r-12" })).toBe(false);
  // The file that was replaced is not the file that was written.
  expect(is({ hash: h("c"), text: "" })).toBe(false);
  // Other bytes, or another copy of the same file.
  expect(is({ hash: h("b"), text: "" }, h("d"))).toBe(false);
  expect(is({ hash: h("b"), text: "" }, RECORD.hash, OTHER)).toBe(false);
});

test("a later settling vouches for the earlier one only if it started from what that one wrote", () => {
  const later = (after: SettledCopy["after"], copy = OTHER): SettledCopy => ({
    copy,
    hash: h("d"),
    into: { hash: h("e"), mark: "resolvedBy: legion/r-2" },
    after,
    at: "",
  });
  const kept = { hash: h("9"), text: "resolvedBy: legion/r-2" };
  const vouched = (r: SettledCopy) => isSettledInto([r, RECORD], COPY, RECORD.hash, kept);
  expect(vouched(later({ hash: h("b"), marks: [] }))).toBe(true);
  expect(vouched(later({ hash: h("8"), marks: ["resolvedBy: legion/r-1"] }))).toBe(true);
  // Two settlings side by side, each from the file as it was before either.
  expect(vouched(later({ hash: h("c"), marks: [] }))).toBe(false);
  // Another file's settling.
  expect(
    vouched(later({ hash: h("b"), marks: [] }, "observations/m-ffffffffffffffff.conflict-1.md")),
  ).toBe(false);
  // Two steps away, in either order of lines.
  const third: SettledCopy = {
    copy: "observations/m-0123456789abcdef.conflict-77777777.md",
    hash: h("f"),
    into: { hash: h("7"), mark: "resolvedBy: legion/r-3" },
    after: { hash: h("e"), marks: [] },
    at: "",
  };
  const second = later({ hash: h("b"), marks: [] });
  const now = { hash: h("9"), text: "resolvedBy: legion/r-3" };
  expect(isSettledInto([third, second, RECORD], COPY, RECORD.hash, now)).toBe(true);
  expect(isSettledInto([third, RECORD], COPY, RECORD.hash, now)).toBe(false);
});

test("recording appends one line, beside the other deletions and in order with them", async () => {
  await Promise.all([
    recordDeletion("retell", "r1", Date.UTC(2026, 11, 1)),
    recordSettledCopy(UNDATED, Date.parse(RECORD.at)),
    recordDeletion("retell", "r2", Date.UTC(2026, 11, 1)),
  ]);
  const text = disk.files.get(DELETED_BOOKS_FILE)!;
  expect(text.split("\n")).toHaveLength(4);
  expect(parseSettledCopies(text)).toEqual([RECORD]);
  expect([...effectiveDeletions(text).retell]).toEqual(["r1", "r2"]);
});

test("a log that will not read is not rewritten", async () => {
  disk.files.set(DELETED_BOOKS_FILE, `{"bookId":"h1","at":"2026-09-01"}\n`);
  disk.unreadable.add(DELETED_BOOKS_FILE);
  await expect(recordSettledCopy(UNDATED, 0)).rejects.toBeDefined();
  expect(disk.writes).not.toContain(DELETED_BOOKS_FILE);
});

test("a kept file that moved since the scan says nothing", async () => {
  const kept = new TextEncoder().encode("---\nresolvedBy: legion/r-1\n---\n");
  const hash = await contentHash(kept);
  const input = (read: Uint8Array) => ({
    records: [RECORD],
    local: [
      { path: COPY, mtime: 1, size: 1, hash: RECORD.hash },
      { path: KEPT, mtime: 1, size: 1, hash },
    ],
    remote: {
      [COPY]: { rev: 1, mtime: 1, size: 1, hash: RECORD.hash },
      [KEPT]: { rev: 1, mtime: 1, size: 1, hash },
    },
    ambiguous: new Set<string>(),
    read: async () => read,
  });
  expect([...(await settledCopies(input(kept)))]).toEqual([
    [COPY, { hash: RECORD.hash, here: true }],
  ]);
  const edited = new TextEncoder().encode("---\nresolvedBy: legion/r-1\n---\nedited\n");
  expect((await settledCopies(input(edited))).size).toBe(0);
});
