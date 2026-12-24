// Write a scenario into the demo AppData in the formats the app reads
// (docs/platform/726). Runs before the host answers its first call, so the app
// finds a library, topics, conversations and a key the way a device would.

import { contentHash } from "../platform/app/content-hash";
import { LIBRARY_FILE, libraryBookPath, type LibraryEntry } from "../platform/app/library";
import { SETTINGS_FILE } from "../platform/app/settings";
import { TOPICS_FILE, type Topic } from "../platform/app/topics";
import { threadFileName, type PersistedToolStatus, type Thread, type ThreadMessage } from "../platform/app/threads";
import { picturePath, PICTURES_FILE, type PictureRecord } from "../pictures/store";
import { DRAW_PICTURE_TOOL } from "../pictures/tool";
import { STATE_FILE, type ViewStateFile } from "../platform/app/storage";
import { BOX_DIR } from "../box/store";
import type { BoxItem } from "../box/types";
import { fulltextFile } from "../fulltext/store";
import { FULLTEXT_VERSION, type Fulltext } from "../fulltext/types";
import { audiobookFile } from "../reading/audiobook/store";
import { coverFailurePath, type CoverFailure } from "../reading/covers/cover-cache";
import { parseEpub } from "../reading/epub/file/parse";
import { fulltextFrom } from "../reading/epub/fulltext";
import { paginationFile, parsePagination } from "../reading/epub/pagination-store";
import { recapFile, recapRevision, type RecapCheck } from "../reading/session/recap";
import { createTradeWarsDemoLecture, TRADE_WARS_BOOK_KEY } from "./audiobook-fixture/trade-wars-lecture";
import type { Scenario, ScenarioMessage } from "./scenario";

export interface SeedFile {
  path: string;
  bytes: Uint8Array | string;
}

/** A book key's bytes, or null for a cover-only book. */
export type BookBytes = (key: string) => Promise<Uint8Array | null>;

/** A book key's page table as stored (src/demo/pages/<key>.json), or null when there is none. */
export type BookPages = (key: string) => Promise<unknown>;

const MINUTE = 60_000;

/** A stable fake id for a cover-only book: the hash of its key. */
async function keyHash(key: string): Promise<string> {
  return contentHash(new TextEncoder().encode(`demo:${key}`));
}

/** A demo picture's bytes by file name in src/demo/pictures/, or null. */
export type PictureBytes = (name: string) => Promise<Uint8Array | null>;

// The records and files the seeded replies' pictures point at, filled as the
// threads are written.
interface SeededPictures {
  records: Record<string, PictureRecord>;
  files: SeedFile[];
}

async function messages(
  list: ScenarioMessage[],
  now: number,
  prefix: string,
  pictures: SeededPictures,
  picturesOf: PictureBytes,
): Promise<ThreadMessage[]> {
  const out: ThreadMessage[] = [];
  for (const [i, m] of list.entries()) {
    const ts = now - m.minutesAgo * MINUTE + i;
    const message: ThreadMessage = { id: `${prefix}-${i}`, role: m.role, text: m.text, ts };
    const tools: PersistedToolStatus[] = [];
    if (m.pictures?.length) {
      for (const [j, picture] of m.pictures.entries()) {
        const id = `${prefix}-${i}-picture-${j}`;
        const bytes = picture.image ? await picturesOf(picture.image) : null;
        const record: PictureRecord = { prompt: picture.caption, caption: picture.caption, state: "pending", since: now };
        if (bytes) {
          const hash = await contentHash(bytes);
          const file = picturePath(hash, "image/jpeg");
          pictures.files.push({ path: file, bytes });
          Object.assign(record, { state: "done", since: ts, hash, file });
        }
        pictures.records[id] = record;
        tools.push({
          name: DRAW_PICTURE_TOOL,
          label: "Drawing a picture",
          state: "done",
          receipt: { label: "Drew a picture", summary: picture.caption, link: { kind: "picture", id } },
        });
      }
    }
    for (const [j, visual] of (m.visuals ?? []).entries()) {
      const id = `v-${(await keyHash(`visual:${prefix}:${i}:${j}`)).slice(0, 32)}`;
      tools.push({
        name: "render_visual",
        label: "Rendering a visual",
        state: "done",
        receipt: { label: "Rendered a visual", summary: visual.spec.summary, link: { kind: "visual", ...visual, id } },
      });
    }
    if (tools.length) message.parts = [{ type: "text", text: m.text }, { type: "trace", tools }];
    out.push(message);
  }
  return out;
}

/** The id of a book's seeded book-level conversation; a box item points at it. */
function bookThreadId(hash: string): string {
  return `demo-book-${hash.slice(0, 8)}`;
}

function markThreadId(annotationId: string, mark: Record<string, unknown> | undefined): string {
  return typeof mark?.aiThreadId === "string" ? mark.aiThreadId : `demo-mark-${annotationId}`;
}

/** Every file the scenario puts in AppData. */
export async function seedFiles(
  scenario: Scenario,
  bytesOf: BookBytes,
  pagesOf: BookPages,
  now: number,
  modelId: string,
  picturesOf: PictureBytes = async () => null,
): Promise<SeedFile[]> {
  const out: SeedFile[] = [];
  const pictures: SeededPictures = { records: {}, files: [] };
  const books: Record<string, LibraryEntry> = {};
  const ids = new Map<string, { hash: string; path: string; openedAt?: number }>();
  const topics: Topic[] = [];

  for (const [t, topic] of scenario.library.topics.entries()) {
    const files: Topic["files"] = [];
    for (const book of topic.books) {
      const bytes = await bytesOf(book.key);
      const hash = bytes ? await contentHash(bytes) : await keyHash(book.key);
      const path = libraryBookPath(hash, book.format);
      const openedAt = book.openedMinutesAgo === undefined ? undefined : now - book.openedMinutesAgo * MINUTE;
      ids.set(book.key, { hash, path, openedAt });
      if (bytes) out.push({ path, bytes });
      if (book.key === TRADE_WARS_BOOK_KEY) {
        out.push({ path: audiobookFile(hash), bytes: JSON.stringify(createTradeWarsDemoLecture(hash), null, 2) });
      }
      if (book.typesetCover && book.format === "epub") {
        // Seed the same no-cover marker the shelf writes for a coverless EPUB.
        // Keeping the bytes intact also keeps the id used by saved annotations and threads.
        const cover: CoverFailure = {
          at: now,
          name: book.title,
          path,
          reader: "epub",
          reason: "no-pages",
          message: "Typeset cover selected for the demo shelf",
        };
        out.push({ path: coverFailurePath(hash), bytes: JSON.stringify(cover) });
      }
      const addedAt = now - (book.addedMinutesAgo ?? 60 * 24 * 7) * MINUTE;
      books[hash] = {
        hash,
        title: book.title,
        originalFilename: `${book.title}.${book.format}`,
        addedAt,
        format: book.format,
      };
      files.push({
        path,
        name: book.title,
        addedAt,
        hash,
        ...(openedAt !== undefined ? { lastOpenedAt: openedAt } : {}),
      });
    }
    topics.push({ id: `demo-topic-${t}`, name: topic.name, createdAt: now - 30 * 24 * 60 * MINUTE, files });
  }
  out.push({ path: LIBRARY_FILE, bytes: JSON.stringify({ books }, null, 2) });
  out.push({ path: TOPICS_FILE, bytes: JSON.stringify({ topics }, null, 2) });

  for (const [key, entry] of Object.entries(scenario.threads)) {
    const book = ids.get(key);
    if (!book) throw new Error(`demo threads.json names a book the library does not: ${key}`);
    const threads: Record<string, Thread> = {};
    if (entry.book?.length) {
      const id = bookThreadId(book.hash);
      threads[id] = {
        id,
        annotationId: "",
        book: true,
        // A thread names its book by id, not by file (platform/app/threads.ts).
        path: book.hash,
        createdAt: now - Math.max(...entry.book.map((m) => m.minutesAgo)) * MINUTE,
        messages: await messages(entry.book, now, id, pictures, picturesOf),
      };
    }
    for (const [annotationId, list] of Object.entries(entry.marks ?? {})) {
      // The annotation points at its thread (aiThreadId), so the thread takes that id.
      const mark = scenario.annotations[key]?.find((a) => a.id === annotationId);
      const id = markThreadId(annotationId, mark);
      threads[id] = {
        id,
        annotationId,
        path: book.hash,
        createdAt: now - Math.max(...list.map((m) => m.minutesAgo)) * MINUTE,
        messages: await messages(list, now, id, pictures, picturesOf),
      };
    }
    out.push({ path: threadFileName(book.hash), bytes: JSON.stringify({ threads }, null, 2) });
    const saved = scenario.reading[key]?.recap;
    if (saved) {
      const thread = Object.values(threads).find((one) =>
        saved.annotationId ? one.annotationId === saved.annotationId : one.book);
      if (!thread) throw new Error(`demo recap names a missing thread for ${key}`);
      const check: RecapCheck = {
        threadId: thread.id,
        revision: await recapRevision(thread),
        locale: saved.locale,
        recap: {
          bookId: book.hash,
          threadId: thread.id,
          topic: saved.topic,
          createdAt: now - saved.minutesAgo * MINUTE,
        },
      };
      out.push({ path: recapFile(book.hash), bytes: JSON.stringify(check, null, 2) });
    }
  }

  if (Object.keys(pictures.records).length > 0) {
    out.push(...pictures.files);
    out.push({ path: PICTURES_FILE, bytes: JSON.stringify({ pictures: pictures.records }, null, 2) });
  }

  for (const [key, annotations] of Object.entries(scenario.annotations)) {
    const book = ids.get(key);
    if (!book) throw new Error(`demo annotations.json names a book the library does not: ${key}`);
    out.push({ path: `annotations-${book.hash}.json`, bytes: JSON.stringify(annotations, null, 2) });
  }

  // The account settings the scenario changes; the app fills in the rest.
  if (Object.keys(scenario.settings).length > 0) {
    out.push({ path: SETTINGS_FILE, bytes: JSON.stringify(scenario.settings, null, 2) });
  }

  for (const [i, item] of scenario.box.entries()) {
    const at = now - item.minutesAgo * MINUTE;
    const book = item.book === undefined ? undefined : ids.get(item.book);
    if (item.book !== undefined && !book) throw new Error(`demo box.json names a book the library does not: ${item.book}`);
    const { annotationId, page } = item;
    const mark = item.book !== undefined && annotationId !== undefined
      ? scenario.annotations[item.book]?.find((a) => a.id === annotationId)
      : undefined;
    if (annotationId !== undefined && !mark) throw new Error(`demo box.json names a missing annotation: ${annotationId}`);
    const id = `b-${await keyHash(`box:${i}:${item.cover}`)}`;
    const boxItem: BoxItem = {
      id,
      boxId: `demo-box-${i}`,
      source: "turn",
      cover: item.cover,
      origin: book
        ? {
          place: "book",
          bookId: book.hash,
          threadId: annotationId === undefined ? bookThreadId(book.hash) : markThreadId(annotationId, mark),
          ...(annotationId === undefined ? {} : { annotationId }),
          ...(page === undefined ? {} : { page }),
        }
        : { place: "door", date: new Date(at).toISOString().slice(0, 10) },
      needsDecision: false,
      createdAt: at,
      state: item.state ?? "in-box",
      stateAt: at,
      revision: 1,
    };
    if (item.body !== undefined) boxItem.body = item.body;
    out.push({ path: `${BOX_DIR}/${id}.json`, bytes: JSON.stringify(boxItem, null, 2) });
  }

  // A book read before: what its first open leaves on a device — the position,
  // the page table and the full text cut on it — so Today shows the page and
  // the length before anyone opens it, and the reader opens on that page.
  const states: ViewStateFile["states"] = {};
  for (const [key, { page }] of Object.entries(scenario.reading)) {
    const book = ids.get(key);
    if (!book) throw new Error(`demo reading.json names a book the library does not: ${key}`);
    const bytes = await bytesOf(key);
    const raw = await pagesOf(key);
    const table = raw === null ? null : parsePagination(raw);
    if (!bytes || !table) {
      throw new Error(`demo reading.json: ${key} needs its bytes and a page table this build lays pages by in src/demo/pages/`);
    }
    const index = Math.min(Math.max(1, Math.trunc(page)), table.blocks.length) - 1;
    const fulltext: Fulltext = { version: FULLTEXT_VERSION, ...fulltextFrom(parseEpub(bytes), table) };
    out.push({ path: paginationFile(book.hash), bytes: JSON.stringify(table) });
    out.push({ path: fulltextFile(book.hash), bytes: JSON.stringify(fulltext) });
    states[book.hash] = {
      pageIndex: index,
      scale: "auto",
      scrollMode: 0,
      cfi: table.blocks[index].cfi,
      readAt: book.openedAt ?? now,
    };
  }
  if (Object.keys(states).length > 0) out.push({ path: STATE_FILE, bytes: JSON.stringify({ states }, null, 2) });

  // A key with a fake value: the faux provider (demo/ai.ts) answers before
  // anything would send it.
  out.push({ path: "credentials.json", bytes: JSON.stringify({ "openai-api": { type: "apiKey", key: "demo" } }) });
  // The provider and its models are the device's (docs/36), so device.json; so
  // is the experiment switch that puts Lumen in the corner, on for the demo.
  out.push({
    path: "device.json",
    bytes: JSON.stringify({
      defaultProviderId: "openai-api",
      defaultModelId: modelId,
      everydayModelId: modelId,
      experiments: { companion: true, ...(scenario.name === "audiobook" ? { audiobook: true } : {}) },
    }),
  });
  return out;
}

/** The book ids the scenario's keys came out as, for the box and the voice. */
export async function bookIds(scenario: Scenario, bytesOf: BookBytes): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const topic of scenario.library.topics) {
    for (const book of topic.books) {
      const bytes = await bytesOf(book.key);
      out.set(book.key, bytes ? await contentHash(bytes) : await keyHash(book.key));
    }
  }
  return out;
}
