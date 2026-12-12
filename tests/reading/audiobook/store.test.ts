import { beforeEach, expect, spyOn, test } from "bun:test";
import {
  appendPinnedQa,
  audiobookBookIdOf,
  audiobookFile,
  deleteAudiobookLecture,
  loadAudiobookLecture,
  saveAudiobookLecture,
  toggleSentenceStar,
  updateAudiobookCursor,
} from "../../../src/reading/audiobook/store";
import type {
  AudiobookLecture,
  AudiobookPinnedQa,
} from "../../../src/reading/audiobook/types";
import { installAppData, QUARANTINE_SUFFIX, type FakeDisk } from "../../support/appdata-fake";

const bookId = "book-123";
const file = audiobookFile(bookId);
let disk: FakeDisk;

beforeEach(() => {
  disk = installAppData();
});

function lecture(): AudiobookLecture {
  return {
    version: 1,
    bookId,
    bookTitle: "Trade Wars",
    totalMinutes: 30,
    createdAt: 1,
    updatedAt: 1,
    acts: [
      {
        id: "first",
        index: 0,
        title: "Opening",
        durationMinutes: 15,
        status: "ready",
        cards: [
          { id: "thesis", kind: "thesis", title: "Trade", thesis: "Opening", takeaway: "Evidence" },
        ],
        sentences: [
          { id: "opening", text: "Opening line.", cardId: "thesis" },
          { id: "argument", text: "The first argument.", cardId: "thesis" },
        ],
      },
      {
        id: "second",
        index: 1,
        title: "Conclusion",
        durationMinutes: 15,
        status: "pending",
        cards: [],
        sentences: [],
      },
    ],
    pinnedQas: [],
    cursor: { actIndex: 0, sentenceIndex: 0, updatedAt: 1 },
  };
}

function pinnedQa(id: string, summary = "A summary"): AudiobookPinnedQa {
  return {
    id,
    actId: "first",
    sentenceId: "opening",
    question: "What is the context?",
    summary,
    turns: [
      { role: "user", text: "What is the context?", createdAt: 2 },
      { role: "ai", text: "The opening gives the context.", createdAt: 3 },
    ],
    createdAt: 3,
  };
}

test("audiobook filenames round-trip nonempty book IDs", () => {
  expect(file).toBe("audiobook-book-123.json");
  expect(audiobookBookIdOf(file)).toBe(bookId);
  expect(audiobookBookIdOf("outline-book-123.json")).toBeNull();
  expect(audiobookBookIdOf("threads-audiobook-book-123.json")).toBeNull();
  expect(audiobookBookIdOf("audiobook-.json")).toBeNull();
  expect(audiobookBookIdOf(`${file}${QUARANTINE_SUFFIX}`)).toBeNull();
});

test("a lecture round-trips in its own pretty-printed AppData file", async () => {
  const original = lecture();
  await saveAudiobookLecture(original);
  expect(disk.files.get(file)).toBe(JSON.stringify(original, null, 2));
  expect(await loadAudiobookLecture(bookId)).toEqual(original);
});

test.each(["{not json", '{"version":2,"bookId":"book-123"}'])(
  "a corrupt lecture is quarantined with its bytes intact (%s)",
  async (contents) => {
    disk.files.set(file, contents);
    expect(await loadAudiobookLecture(bookId)).toBeNull();
    expect(disk.files.has(file)).toBe(false);
    expect(disk.files.get(`${file}${QUARANTINE_SUFFIX}`)).toBe(contents);
  },
);

test("a failed read rejects edits and preserves the original file", async () => {
  await saveAudiobookLecture(lecture());
  const original = disk.files.get(file);
  disk.unreadable.add(file);

  await expect(updateAudiobookCursor(bookId, { actIndex: 1, sentenceIndex: 0 })).rejects.toThrow(
    `${file} could not be read`,
  );
  await expect(toggleSentenceStar(bookId, "first", "opening")).rejects.toThrow();
  await expect(appendPinnedQa(bookId, pinnedQa("one"))).rejects.toThrow();
  expect(disk.files.get(file)).toBe(original);
  expect(disk.writes).toEqual([file]);

  disk.unreadable.delete(file);
  const starred = await toggleSentenceStar(bookId, "first", "opening");
  expect(starred?.acts[0]?.sentences[0]?.starred).toBe(true);
});

test("loads and edits return null for a missing lecture", async () => {
  expect(await loadAudiobookLecture(bookId)).toBeNull();
  expect(await updateAudiobookCursor(bookId, { actIndex: 0, sentenceIndex: 0 })).toBeNull();
  expect(await toggleSentenceStar(bookId, "first", "opening")).toBeNull();
  expect(await appendPinnedQa(bookId, pinnedQa("one"))).toBeNull();
  expect(disk.writes).toEqual([]);
});

test("cursor updates clamp to the selected act and persist both timestamps", async () => {
  await saveAudiobookLecture(lecture());
  const first = await updateAudiobookCursor(bookId, { actIndex: -5, sentenceIndex: 9, updatedAt: 2 });
  expect(first?.cursor).toEqual({ actIndex: 0, sentenceIndex: 1, updatedAt: 2 });
  expect(first?.updatedAt).toBe(2);
  expect(await loadAudiobookLecture(bookId)).toEqual(first);

  const second = await updateAudiobookCursor(bookId, { actIndex: 9, sentenceIndex: 9, updatedAt: 3 });
  expect(second?.cursor).toEqual({ actIndex: 1, sentenceIndex: 0, updatedAt: 3 });
  expect(second?.updatedAt).toBe(3);
  expect(await loadAudiobookLecture(bookId)).toEqual(second);
});

test("a cursor in a lecture with no acts stays at the origin", async () => {
  await saveAudiobookLecture({ ...lecture(), acts: [] });
  spyOn(Date, "now").mockReturnValue(10);
  const updated = await updateAudiobookCursor(bookId, { actIndex: 9, sentenceIndex: -1 });
  expect(updated?.cursor).toEqual({ actIndex: 0, sentenceIndex: 0, updatedAt: 10 });
  expect(updated?.updatedAt).toBe(10);
});

test("starring toggles the matching sentence and leaves the cursor timestamp alone", async () => {
  await saveAudiobookLecture(lecture());
  const starred = await toggleSentenceStar(bookId, "first", "opening", 2);
  expect(starred?.acts[0]?.sentences.map((sentence) => sentence.starred)).toEqual([true, undefined]);
  expect(starred?.updatedAt).toBe(2);
  expect(starred?.cursor.updatedAt).toBe(1);
  expect(await loadAudiobookLecture(bookId)).toEqual(starred);

  const unstarred = await toggleSentenceStar(bookId, "first", "opening", 3);
  expect(unstarred?.acts[0]?.sentences[0]?.starred).toBe(false);
  expect(await loadAudiobookLecture(bookId)).toEqual(unstarred);
});

test("starring a missing act or a missing sentence leaves the lecture untouched", async () => {
  const original = lecture();
  await saveAudiobookLecture(original);
  expect(await toggleSentenceStar(bookId, "missing", "opening", 2)).toEqual(original);
  expect(await toggleSentenceStar(bookId, "first", "missing", 3)).toEqual(original);
  expect(disk.writes).toEqual([file]);
});

test("pinned Q&A appends and replaces duplicate IDs in place", async () => {
  const original = pinnedQa("one");
  const other = pinnedQa("two");
  await saveAudiobookLecture({ ...lecture(), pinnedQas: [original, other, original] });

  const third = pinnedQa("three");
  const appended = await appendPinnedQa(bookId, third, 4);
  expect(appended?.pinnedQas).toEqual([original, other, original, third]);
  expect(appended?.updatedAt).toBe(4);
  expect(await loadAudiobookLecture(bookId)).toEqual(appended);

  const replacement = pinnedQa("one", "An updated summary");
  const replaced = await appendPinnedQa(bookId, replacement, 5);
  expect(replaced?.pinnedQas).toEqual([replacement, other, third]);
  expect(replaced?.updatedAt).toBe(5);
  expect(replaced?.cursor.updatedAt).toBe(1);
  expect(await loadAudiobookLecture(bookId)).toEqual(replaced);
});

test("overlapping edits preserve the cursor, star, and pinned Q&A", async () => {
  await saveAudiobookLecture(lecture());
  const qa = pinnedQa("one");
  await Promise.all([
    updateAudiobookCursor(bookId, { actIndex: 0, sentenceIndex: 1, updatedAt: 2 }),
    toggleSentenceStar(bookId, "first", "opening", 3),
    appendPinnedQa(bookId, qa, 4),
  ]);
  const stored = await loadAudiobookLecture(bookId);
  expect(stored?.cursor).toEqual({ actIndex: 0, sentenceIndex: 1, updatedAt: 2 });
  expect(stored?.acts[0]?.sentences[0]?.starred).toBe(true);
  expect(stored?.pinnedQas).toEqual([qa]);
  expect(stored?.updatedAt).toBe(4);
});

test("deleting removes only the requested lecture", async () => {
  await saveAudiobookLecture(lecture());
  await saveAudiobookLecture({ ...lecture(), bookId: "other" });
  await deleteAudiobookLecture(bookId);
  await deleteAudiobookLecture(bookId);

  expect(await loadAudiobookLecture(bookId)).toBeNull();
  expect(await loadAudiobookLecture("other")).toEqual({ ...lecture(), bookId: "other" });
});
