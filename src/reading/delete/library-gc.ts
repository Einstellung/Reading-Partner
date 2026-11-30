// The library's own reclamation (docs/platform/718): a book nothing points at
// any more goes, through the same deleteBook the reader's delete takes, except
// that the observations of the book stay: the reader did not ask for it to go.
//
// A document is live when something outside the library names it, or a live
// document lists it as a supplement. What names a document is read off the
// palace's `library` references (palace/kinds.ts), sorted once into the three
// kinds below; tests/reading/delete/library-gc.test.ts fails when a row is
// added that refers to the library and is in none of them.
//
//   roots       topics.json files[].hash, a retell's materials, a kept
//               article's document, the documents of a link intake not yet
//               attached to a topic. A topic row written before 2026-09-21 has
//               no hash; it keeps every entry whose file name is its name.
//   edges       supplements-<owner>.json items[].hash, followed only from a
//               live owner: a dead book's list keeps nothing alive.
//   not a ref   files named after a book (marks, threads, prep, pagination,
//               covers: they go with it), reading-state.json (a position), the
//               deletion log, the distillation cursor.
//
// Three conditions stand between "unreferenced" and "collected", each for a
// path on which this device's view can be behind another device's:
//
//   - No clean sync pass, nothing. sync-state.json's lastSyncAt is the end of
//     the last pass that pulled everything the remote listed; sign-out clears
//     it. Without one this device's topics.json is not the account's.
//   - The bytes have been on this device for the grace period before that
//     pass. library.json and topics.json sync apart: the importing device
//     writes the entry first and the topic row after (importBook, then
//     addFileToTopic, and a link intake's row waits for the reader's pick), a
//     pass claims what is dirty when it starts, and Drive lists eventually. So
//     the entry can arrive a pass, or a stretch offline, ahead of what points
//     at it. The local blob's mtime is when this device first held the book;
//     the entry's addedAt is the floor, in case the blob came first.
//   - Bytes this device does not hold are not its to collect, the same
//     standing the books channel asks before it removes a blob (engine.ts
//     syncBooks): a phone that holds only what it opened judges only that.
//
// Every file a reference could be in is read in full or nothing is collected:
// a list that will not parse may hold the one reference that keeps a book.
//
// The verdict is pure; the marker reads the disk through the housekeeper's
// read-only io, and its flow judges again just before each deletion, so a
// book filed while the housekeeper ran stays.

import { appMarkReadIo, type GarbageMarker, type Mark, type MarkReadIo } from "../../housekeeper";
import { resolvePalace } from "../../palace";
import { bookExtension, LIBRARY_FILE, type BookFormat } from "../../platform/app/library";
import { basename } from "../../platform/app/path";
import { TOPICS_FILE } from "../../platform/app/topics";
import { isObject } from "../../platform/std/json";
import { loadState } from "../../platform/sync/state";
import { INTAKES_DIR, parseIntake } from "../ingest/intake-store";
import { SAVED_ARTICLES_FILE } from "../saved/saved-articles";
import { deleteBook, liveDeleteBookDeps, type DeleteBookDeps } from "./delete-book";

/** The name the library row's retention gives (palace/kinds.ts). */
export const LIBRARY_GC_MARKER = "library-unreferenced";

/** How long a book has to have been on this device before its last clean pass. */
export const LIBRARY_GC_GRACE_MS = 7 * 86_400_000;

export interface LibraryGcEntry {
  addedAt: number;
  originalFilename?: string;
  format?: BookFormat;
}

export interface LibraryGcInput {
  /** library.json, by book id. */
  library: Readonly<Record<string, LibraryGcEntry>>;
  /** Documents something outside the library names directly. */
  roots: readonly string[];
  /** The names of topic rows that carry no hash. */
  hashlessNames: readonly string[];
  /** Each supplements-<owner>.json, as the hashes it lists, by owner. */
  supplements: ReadonlyMap<string, readonly string[]>;
  /** When this device last finished a clean sync pass; null when it never has or signed out. */
  lastCleanPassAt: number | null;
  /** When this device first held each book's bytes (its blob's mtime); absent when it does not. */
  heldSince: ReadonlyMap<string, number>;
}

export interface LibraryGcVerdict {
  /** Every document reachable from the roots, in the library or not. */
  live: ReadonlySet<string>;
  /** Library entries nothing reaches, sorted. */
  unreferenced: string[];
  /** The unreferenced entries that may go now. */
  collect: string[];
  /** The unreferenced entries that stay for now, and why. */
  held: { id: string; why: string }[];
}

/** The documents reachable from `roots` through live owners' supplement lists. */
export function reachable(
  roots: Iterable<string>,
  supplements: ReadonlyMap<string, readonly string[]>,
): Set<string> {
  const live = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (live.has(id)) continue;
    live.add(id);
    for (const next of supplements.get(id) ?? []) if (!live.has(next)) stack.push(next);
  }
  return live;
}

export function libraryVerdict(input: LibraryGcInput): LibraryGcVerdict {
  const names = new Set(input.hashlessNames);
  const roots = [...input.roots];
  for (const [id, entry] of Object.entries(input.library)) {
    if (entry.originalFilename !== undefined && names.has(entry.originalFilename)) roots.push(id);
  }
  const live = reachable(roots, input.supplements);
  const unreferenced = Object.keys(input.library)
    .filter((id) => !live.has(id))
    .sort();
  const collect: string[] = [];
  const held: { id: string; why: string }[] = [];
  const pass = input.lastCleanPassAt;
  for (const id of unreferenced) {
    if (pass === null) {
      held.push({ id, why: "no clean sync pass" });
      continue;
    }
    const blob = input.heldSince.get(id);
    if (blob === undefined) {
      held.push({ id, why: "bytes not on this device" });
      continue;
    }
    const since = Math.max(blob, input.library[id].addedAt);
    if (since > pass - LIBRARY_GC_GRACE_MS) {
      held.push({ id, why: `held since ${new Date(since).toISOString()}, inside the grace before the last clean pass` });
      continue;
    }
    collect.push(id);
  }
  return { live, unreferenced, collect, held };
}

// --- reading the disk -------------------------------------------------------

/** Why the disk could not be read into an input; nothing is collected. */
export class LibraryGcUnreadable extends Error {}

function fail(path: string, what = "will not read"): never {
  throw new LibraryGcUnreadable(`${path} ${what}`);
}

// A file that is absent is null; one that is there and will not read or parse
// throws. io.readText answers null for both, so the stat tells them apart.
async function readJson(io: MarkReadIo, path: string): Promise<unknown> {
  if ((await io.stat(path)) === null) return null;
  const text = await io.readText(path);
  if (text === null) fail(path);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail(path, "is not JSON");
  }
}

function hashesIn(list: unknown, field: string, path: string): string[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) fail(path, `has no ${field} list`);
  const out: string[] = [];
  for (const item of list) {
    if (isObject(item) && typeof item[field] === "string" && item[field] !== "") out.push(item[field] as string);
  }
  return out;
}

async function blobSince(io: MarkReadIo, id: string, format: BookFormat | undefined): Promise<number | null> {
  // The extension follows the bytes, so an entry without a format may still be an EPUB.
  const exts = [bookExtension(format), format === "epub" ? "pdf" : "epub"];
  for (const ext of exts) {
    const st = await io.stat(`library/${id}.${ext}`);
    if (st) return st.mtimeMs > 0 ? st.mtimeMs : null;
  }
  return null;
}

/** Everything libraryVerdict needs, read through `io`. Throws LibraryGcUnreadable. */
export async function readLibraryGcInput(
  io: MarkReadIo,
  lastCleanPassAt: number | null,
): Promise<LibraryGcInput> {
  const lib = await readJson(io, LIBRARY_FILE);
  let books: Record<string, unknown> = {};
  if (lib !== null) {
    if (!isObject(lib) || !isObject(lib.books)) fail(LIBRARY_FILE, "has no books map");
    books = lib.books;
  }
  const library: Record<string, LibraryGcEntry> = {};
  for (const [id, raw] of Object.entries(books)) {
    if (!isObject(raw)) continue;
    library[id] = {
      addedAt: typeof raw.addedAt === "number" ? raw.addedAt : Number.POSITIVE_INFINITY,
      ...(typeof raw.originalFilename === "string" ? { originalFilename: raw.originalFilename } : {}),
      ...(raw.format === "epub" || raw.format === "pdf" ? { format: raw.format } : {}),
    };
  }

  const roots: string[] = [];
  const hashlessNames: string[] = [];
  const topics = await readJson(io, TOPICS_FILE);
  if (topics !== null) {
    if (!isObject(topics) || !Array.isArray(topics.topics)) fail(TOPICS_FILE, "has no topics list");
    for (const topic of topics.topics) {
      if (!isObject(topic)) continue;
      if (!Array.isArray(topic.files)) continue;
      for (const file of topic.files) {
        if (!isObject(file)) continue;
        if (typeof file.hash === "string" && file.hash !== "") roots.push(file.hash);
        else if (typeof file.path === "string") hashlessNames.push(basename(file.path));
      }
    }
  }

  const saved = await readJson(io, SAVED_ARTICLES_FILE);
  if (saved !== null) roots.push(...hashesIn(saved, "documentHash", SAVED_ARTICLES_FILE));

  const supplements = new Map<string, string[]>();
  for (const entry of await io.list("")) {
    if (!entry.isFile) continue;
    const hit = resolvePalace(entry.name);
    if (!hit || hit.id === null) continue;
    if (hit.row.kind === "supplements") {
      const list = await readJson(io, entry.name);
      if (list === null) continue;
      if (!isObject(list)) fail(entry.name, "is not a list");
      supplements.set(hit.id, hashesIn(list.items, "hash", entry.name));
    } else if (hit.row.kind === "retell") {
      const retell = await readJson(io, entry.name);
      if (retell === null) continue;
      if (!isObject(retell)) fail(entry.name, "is not a retell");
      roots.push(...hashesIn(retell.materials, "bookId", entry.name));
    }
  }

  for (const entry of await io.list(INTAKES_DIR)) {
    if (!entry.isFile || !entry.name.endsWith(".json")) continue;
    const path = `${INTAKES_DIR}/${entry.name}`;
    // Listed, so a null read is a file that will not read, not one that is gone.
    const text = await io.readText(path);
    if (text === null) fail(path);
    const intake = parseIntake(text);
    if (!intake) fail(path, "is not an intake");
    if (intake.attachedTo !== null) continue;
    for (const doc of intake.documents) roots.push(doc.hash);
  }

  const heldSince = new Map<string, number>();
  for (const [id, entry] of Object.entries(library)) {
    const since = await blobSince(io, id, entry.format);
    if (since !== null) heldSince.set(id, since);
  }

  return { library, roots, hashlessNames, supplements, lastCleanPassAt, heldSince };
}

// --- the marker -------------------------------------------------------------

export interface LibraryGcDeps {
  /** sync-state.json's lastSyncAt: null when signed out or never clean. */
  lastCleanPassAt(): Promise<number | null>;
  /** reclaimBook on the real host. */
  deleteBook(bookId: string): Promise<void>;
  /** What the flow reads the disk through before each deletion. */
  io: MarkReadIo;
}

async function judge(io: MarkReadIo, deps: LibraryGcDeps): Promise<LibraryGcVerdict | null> {
  try {
    return libraryVerdict(await readLibraryGcInput(io, await deps.lastCleanPassAt()));
  } catch (e) {
    if (e instanceof LibraryGcUnreadable) {
      console.warn("library reclamation skipped:", e.message);
      return null;
    }
    throw e;
  }
}

export function libraryGcMarker(deps: LibraryGcDeps): GarbageMarker {
  return {
    name: LIBRARY_GC_MARKER,
    async mark({ io }) {
      const verdict = await judge(io, deps);
      if (!verdict) return [];
      return verdict.collect.map(
        (id): Mark => ({
          path: LIBRARY_FILE,
          action: "flow",
          subject: id,
          reason: `book ${id} is in no topic and no live book's supplements`,
        }),
      );
    },
    async carryOut(mark) {
      const id = mark.subject;
      if (!id) return;
      // Judged again on the disk as it is now: a pass since the mark may have
      // brought a row that files it, or an earlier flow took it with its owner.
      const verdict = await judge(deps.io, deps);
      if (!verdict || !verdict.collect.includes(id)) return;
      await deps.deleteBook(id);
    },
  };
}

/**
 * Delete a reclaimed book: everything the reader's delete takes, the mark
 * cursor included, but not the observations of the book or its supplements.
 */
export async function reclaimBook(
  bookId: string,
  deps: DeleteBookDeps = liveDeleteBookDeps,
): Promise<void> {
  await deleteBook(bookId, deps, { keepObservations: true });
}

/** The marker on the real host, as the shell registers it (useShellBootstrap). */
export function liveLibraryGcMarker(): GarbageMarker {
  return libraryGcMarker({
    lastCleanPassAt: async () => (await loadState()).lastSyncAt,
    deleteBook: (id) => reclaimBook(id),
    io: appMarkReadIo,
  });
}
