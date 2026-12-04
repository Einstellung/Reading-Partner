import { expect, test } from "bun:test";
import { chapterAt, outlineRows, revealScrollTop, ruleAt } from "../../../../../src/ui/components/reader/sidebar/outline-rows";

const BOOK = [
  { title: "One", level: 0, page: 1 },
  { title: "Two", level: 1, page: 9 },
];

const SUPPS = [
  { hash: "s1", title: "A page", sourceUrl: "https://www.example.com/x", addedAt: 1 },
  { hash: "s2", title: "Another", addedAt: 2 },
];

const source = (url: string | undefined) => (url ? new URL(url).hostname.replace(/^www\./, "") : "");

test("with no supplements the list is the book's outline and nothing else", () => {
  const rows = outlineRows({
    bookOutline: BOOK,
    bookTitle: "The Book",
    supplements: [],
    docId: "b",
    bookId: "b",
    page: null,
    displaySource: source,
  });
  expect(rows.map((r) => r.kind)).toEqual(["chapter", "chapter"]);
  expect(ruleAt(rows)).toBe(-1);
});

test("supplements come after the chapters, with their domain and the rule above them", () => {
  const rows = outlineRows({
    bookOutline: BOOK,
    bookTitle: "The Book",
    supplements: SUPPS,
    docId: "b",
    bookId: "b",
    page: null,
    displaySource: source,
  });
  expect(rows.map((r) => r.kind)).toEqual(["chapter", "chapter", "supplement", "supplement"]);
  expect(ruleAt(rows)).toBe(2);
  expect(rows[2]).toMatchObject({ title: "A page", source: "example.com", current: false });
  expect(rows[3]).toMatchObject({ title: "Another", source: "", current: false });
});

test("the row the reader is on is the lit one", () => {
  const rows = outlineRows({
    bookOutline: BOOK,
    bookTitle: "The Book",
    supplements: SUPPS,
    docId: "s2",
    bookId: "b",
    page: null,
    displaySource: source,
  });
  expect(rows.filter((r) => r.current)).toHaveLength(1);
  expect(rows.find((r) => r.current)).toMatchObject({ kind: "supplement", hash: "s2" });
  // The chapters are still the book's, and still drawn: they are the way back.
  expect(rows.filter((r) => r.kind === "chapter")).toHaveLength(2);
});

test("a book with no outline gets a row of its own to go back to, only when it needs one", () => {
  const withSupps = outlineRows({
    bookOutline: [],
    bookTitle: "Scanned",
    supplements: SUPPS,
    docId: "s1",
    bookId: "b",
    page: null,
    displaySource: source,
  });
  expect(withSupps.map((r) => r.kind)).toEqual(["book", "supplement", "supplement"]);
  expect(ruleAt(withSupps)).toBe(0);
  expect(withSupps[0]).toMatchObject({ title: "Scanned", current: false });

  const alone = outlineRows({
    bookOutline: [],
    bookTitle: "Scanned",
    supplements: [],
    docId: "b",
    bookId: "b",
    page: null,
    displaySource: source,
  });
  expect(alone).toEqual([]);
});

const LETTERS = [
  { title: "Frankenstein", level: 0, page: 2 },
  { title: "Letter 1", level: 0, page: 4 },
  { title: "Letter 2", level: 0, page: 7 },
  { title: "Letter 3", level: 0, page: 10 },
];

test("the chapter the reader is in is the last one started at or before the page", () => {
  expect(chapterAt(LETTERS, 8)).toBe(2);
  expect(chapterAt(LETTERS, 7)).toBe(2);
  expect(chapterAt(LETTERS, 9)).toBe(2);
  expect(chapterAt(LETTERS, 200)).toBe(3);
  expect(chapterAt(LETTERS, 1)).toBeNull();
  expect(chapterAt([], 5)).toBeNull();
});

test("in a nested outline the deepest entry that has started is the one", () => {
  const nested = [
    { title: "Part I", level: 0, page: 3 },
    { title: "Chapter 1", level: 1, page: 3 },
    { title: "Chapter 2", level: 1, page: 9 },
    { title: "Part II", level: 0, page: 20 },
  ];
  expect(chapterAt(nested, 3)).toBe(1);
  expect(chapterAt(nested, 12)).toBe(2);
  expect(chapterAt(nested, 20)).toBe(3);
});

test("an entry listed out of page order does not pull the mark back", () => {
  const odd = [
    { title: "One", level: 0, page: 5 },
    { title: "Two", level: 0, page: 30 },
    { title: "Note on One", level: 1, page: 6 },
  ];
  expect(chapterAt(odd, 40)).toBe(1);
  expect(chapterAt(odd, 10)).toBe(2);
});

test("the chapter is marked only while the book is on screen", () => {
  const onBook = outlineRows({
    bookOutline: LETTERS,
    bookTitle: "F",
    supplements: SUPPS,
    docId: "b",
    bookId: "b",
    page: 8,
    displaySource: source,
  });
  expect(onBook.filter((r) => r.current)).toEqual([
    { kind: "chapter", title: "Letter 2", level: 0, page: 7, current: true },
  ]);

  const onSupp = outlineRows({
    bookOutline: LETTERS,
    bookTitle: "F",
    supplements: SUPPS,
    docId: "s1",
    bookId: "b",
    page: 8,
    displaySource: source,
  });
  expect(onSupp.filter((r) => r.kind === "chapter" && r.current)).toHaveLength(0);
});

test("a row already in view is left where it is; one out of view is centred", () => {
  const view = { scrollTop: 100, height: 400 };
  expect(revealScrollTop(view, { top: 100, height: 40 })).toBeNull();
  expect(revealScrollTop(view, { top: 460, height: 40 })).toBeNull();
  expect(revealScrollTop(view, { top: 480, height: 40 })).toBe(300);
  expect(revealScrollTop(view, { top: 80, height: 40 })).toBe(0);
  expect(revealScrollTop({ scrollTop: 0, height: 400 }, { top: 1000, height: 40 })).toBe(820);
});
