import { expect, test } from "bun:test";
import type { MarkReadIo } from "../../../src/housekeeper";
import { PALACE } from "../../../src/palace";
import {
  LIBRARY_GC_GRACE_MS,
  LIBRARY_GC_MARKER,
  LibraryGcUnreadable,
  libraryGcMarker,
  libraryVerdict,
  reachable,
  readLibraryGcInput,
  type LibraryGcInput,
} from "../../../src/reading/delete/library-gc";

const DAY = 86_400_000;
const PASS = 100 * DAY;
const OLD = PASS - LIBRARY_GC_GRACE_MS - DAY;

function h(n: number): string {
  return n.toString(16).padStart(32, "0");
}

// --- the verdict ------------------------------------------------------------

function input(over: Partial<LibraryGcInput>): LibraryGcInput {
  return {
    library: {},
    roots: [],
    hashlessNames: [],
    supplements: new Map(),
    lastCleanPassAt: PASS,
    heldSince: new Map(),
    ...over,
  };
}

test("a supplement is live through a live owner, and a dead owner's list keeps nothing", () => {
  const sup = new Map([
    [h(1), [h(2)]],
    [h(2), [h(3)]],
    [h(9), [h(4)]],
  ]);
  expect([...reachable([h(1)], sup)].sort()).toEqual([h(1), h(2), h(3)]);
  expect(reachable([h(1)], sup).has(h(4))).toBe(false);
  // Two books that list each other and nothing else lists: both unreachable.
  expect(reachable([], new Map([[h(5), [h(6)]], [h(6), [h(5)]]])).size).toBe(0);
});

test("only what is unreferenced, held long enough before the last clean pass, is collected", () => {
  const library = {
    [h(1)]: { addedAt: OLD },
    [h(2)]: { addedAt: OLD },
    [h(3)]: { addedAt: OLD },
    [h(4)]: { addedAt: OLD },
    [h(5)]: { addedAt: PASS - DAY },
  };
  const heldSince = new Map([
    [h(1), OLD],
    [h(2), OLD],
    // Arrived on this device a day before the pass, whenever it was imported.
    [h(3), PASS - DAY],
    // h(4) is not on this device.
    [h(5), OLD],
  ]);
  const v = libraryVerdict(input({ library, roots: [h(1)], heldSince }));
  expect(v.unreferenced).toEqual([h(2), h(3), h(4), h(5)]);
  expect(v.collect).toEqual([h(2)]);
  expect(v.held.map((x) => x.id)).toEqual([h(3), h(4), h(5)]);
  expect(v.held[1].why).toBe("bytes not on this device");
});

test("no clean pass collects nothing", () => {
  const v = libraryVerdict(
    input({ library: { [h(2)]: { addedAt: OLD } }, heldSince: new Map([[h(2), OLD]]), lastCleanPassAt: null }),
  );
  expect(v.unreferenced).toEqual([h(2)]);
  expect(v.collect).toEqual([]);
});

test("a topic row without a hash keeps the entry of the same file name", () => {
  const v = libraryVerdict(
    input({
      library: { [h(2)]: { addedAt: OLD, originalFilename: "a.pdf" }, [h(3)]: { addedAt: OLD } },
      hashlessNames: ["a.pdf"],
      heldSince: new Map([
        [h(2), OLD],
        [h(3), OLD],
      ]),
    }),
  );
  expect(v.collect).toEqual([h(3)]);
});

// --- reading the disk -------------------------------------------------------

type Disk = Record<string, string | { bytes: true; mtime: number } | null>;

function fakeIo(disk: Disk): MarkReadIo {
  return {
    async list(dir) {
      const prefix = dir === "" ? "" : `${dir}/`;
      const names = new Set<string>();
      const out = [];
      for (const path of Object.keys(disk)) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const name = rest.split("/")[0];
        if (names.has(name)) continue;
        names.add(name);
        out.push({ name, isFile: !rest.includes("/") });
      }
      return out;
    },
    async stat(path) {
      if (!(path in disk)) return null;
      const v = disk[path];
      return { mtimeMs: v !== null && typeof v === "object" ? v.mtime : 1, size: 1 };
    },
    async readText(path) {
      const v = disk[path];
      return typeof v === "string" ? v : null;
    },
  };
}

function disk(): Disk {
  const books: Record<string, unknown> = {};
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) books[h(n)] = { hash: h(n), addedAt: OLD, originalFilename: `${n}.pdf` };
  const d: Disk = {
    "library.json": JSON.stringify({ books }),
    "topics.json": JSON.stringify({ topics: [{ id: "t", files: [{ path: "x/1.pdf", hash: h(1) }] }] }),
    [`supplements-${h(1)}.json`]: JSON.stringify({ items: [{ hash: h(2) }] }),
    // An owner nothing reaches: its list keeps h(8) no more than itself.
    [`supplements-${h(7)}.json`]: JSON.stringify({ items: [{ hash: h(8) }] }),
    "retell-1786097054089.json": JSON.stringify({ id: "1786097054089", materials: [{ bookId: h(3) }] }),
    "saved-articles.json": JSON.stringify([{ id: "a", documentHash: h(4) }]),
    "link-intakes/i1.json": JSON.stringify({
      id: "i1",
      url: "https://example.com",
      state: "filed",
      documents: [{ hash: h(5), title: "x", format: "pdf", pages: 0, chars: 0, path: "p" }],
    }),
    "link-intakes/i2.json": JSON.stringify({
      id: "i2",
      url: "https://example.com",
      state: "filed",
      attachedTo: "t",
      documents: [{ hash: h(6), title: "x", format: "pdf", pages: 0, chars: 0, path: "p" }],
    }),
  };
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) d[`library/${h(n)}.pdf`] = { bytes: true, mtime: OLD };
  return d;
}

test("every kind of reference is read off the disk", async () => {
  const v = libraryVerdict(await readLibraryGcInput(fakeIo(disk()), PASS));
  // Topic, its book's supplement, a retell's material, a kept article's
  // document, a pending intake's document. An attached intake is the topic's to
  // speak for, and a dead owner's list speaks for nothing.
  expect(v.collect).toEqual([h(6), h(7), h(8)]);
});

test("an EPUB filed without a format is found under its own extension", async () => {
  const d = disk();
  delete d[`library/${h(7)}.pdf`];
  d[`library/${h(7)}.epub`] = { bytes: true, mtime: OLD };
  const v = libraryVerdict(await readLibraryGcInput(fakeIo(d), PASS));
  expect(v.collect).toContain(h(7));
});

test("a reference file that is there and will not read stops the whole verdict", async () => {
  for (const path of ["topics.json", `supplements-${h(1)}.json`, "saved-articles.json", "link-intakes/i1.json"]) {
    const d = disk();
    d[path] = "{ not json";
    await expect(readLibraryGcInput(fakeIo(d), PASS)).rejects.toBeInstanceOf(LibraryGcUnreadable);
    const d2 = disk();
    d2[path] = null;
    await expect(readLibraryGcInput(fakeIo(d2), PASS)).rejects.toBeInstanceOf(LibraryGcUnreadable);
  }
});

// --- the marker ---------------------------------------------------------------

test("the marker marks library.json per book, and its flow judges again before deleting", async () => {
  const d = disk();
  const deleted: string[] = [];
  const io = fakeIo(d);
  const marker = libraryGcMarker({
    lastCleanPassAt: async () => PASS,
    deleteBook: async (id) => {
      deleted.push(id);
    },
    io,
  });
  expect(marker.name).toBe(LIBRARY_GC_MARKER);
  const marks = await marker.mark({ io, now: PASS });
  expect(marks.map((m) => [m.path, m.action, m.subject])).toEqual([
    ["library.json", "flow", h(6)],
    ["library.json", "flow", h(7)],
    ["library.json", "flow", h(8)],
  ]);
  // Filed between the mark and the flow, by a pass or by the reader.
  d["topics.json"] = JSON.stringify({
    topics: [{ id: "t", files: [{ path: "x/1.pdf", hash: h(1) }, { path: "x/7.pdf", hash: h(7) }] }],
  });
  for (const mark of marks) await marker.carryOut?.(mark);
  // h(8) is h(7)'s supplement, so filing h(7) keeps it too.
  expect(deleted).toEqual([h(6)]);
});

test("the marker marks nothing when the disk will not read or there is no clean pass", async () => {
  const d = disk();
  d["topics.json"] = "{";
  const io = fakeIo(d);
  const noop = async () => {};
  expect(await libraryGcMarker({ lastCleanPassAt: async () => PASS, deleteBook: noop, io }).mark({ io, now: PASS })).toEqual([]);
  const ok = fakeIo(disk());
  expect(
    await libraryGcMarker({ lastCleanPassAt: async () => null, deleteBook: noop, io: ok }).mark({ io: ok, now: PASS }),
  ).toEqual([]);
});

// --- the guard ------------------------------------------------------------------

// Every palace row that refers to the library is one of: a root the verdict
// reads, the supplement edge, a file named after the book (it goes with it), or
// a reference that keeps nothing alive. A new row that refers to the library
// fails here until library-gc.ts has decided which.
const ROOTS = [
  "topics:files[].hash",
  "retell:materials[].bookId",
  "saved-articles:documentHash",
  "link-intake:documents[].hash",
];
const EDGES = ["supplements:items[].hash"];
const NOT_REFERENCES = [
  // A reading position, not a shelf.
  "reading-state:bookId",
  // The deletion log names what is gone.
  "deleted-books:bookId",
  // The distillation cursor, keyed by book.
  "observation-meta:distilledMarks{}",
];

test("every reference to the library is sorted into roots, edges, owned files or none", () => {
  const unsorted: string[] = [];
  for (const row of PALACE) {
    for (const ref of row.refs) {
      if (ref.kind !== "library") continue;
      const key = `${row.kind}:${ref.via}`;
      const owned = row.id === "bookId" && (ref.via === "bookId" || ref.via === "hash") && row.deleteWith === "book";
      const listed = [...ROOTS, ...EDGES, ...NOT_REFERENCES].includes(key);
      if (owned === listed) unsorted.push(key);
    }
  }
  expect(unsorted).toEqual([]);
});
