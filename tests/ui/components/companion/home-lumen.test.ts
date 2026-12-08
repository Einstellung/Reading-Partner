// Lumen on Today's hero (src/ui/components/companion/home-lumen.ts): what his
// bubble says, and when he stands in the hero rather than at the top.
//
// Run: bun test.

import { afterEach, expect, test } from "bun:test";

import { setLocale } from "../../../../src/i18n";
import { homeBubble, lumenAtHome } from "../../../../src/ui/components/companion/home-lumen";

afterEach(() => setLocale("en"));

const recap = { bookId: "book-a", threadId: "thread-a", topic: "特征值和特征向量", createdAt: 500 };

test("the bubble names the last topic and the page, filled into the locale's sentence", () => {
  setLocale("zh-CN");
  expect(homeBubble("book-a", 23, recap)).toEqual({
    bookId: "book-a", page: 23, threadId: "thread-a", line: "上次聊到特征值和特征向量，读到第 23 页",
  });
  setLocale("en");
  expect(homeBubble("book-a", 23, { ...recap, topic: "eigenvalues and eigenvectors" })?.line)
    .toBe("Last time: eigenvalues and eigenvectors, page 23");
});

test("without a topic for this book the bubble says only the page, and opens no conversation", () => {
  setLocale("zh-CN");
  expect(homeBubble("book-a", 23, null)).toEqual({ bookId: "book-a", page: 23, threadId: null, line: "上次读到第 23 页" });
  expect(homeBubble("book-b", 23, recap)).toEqual({ bookId: "book-b", page: 23, threadId: null, line: "上次读到第 23 页" });
});

test("no book or no page draws no bubble", () => {
  expect(homeBubble(null, 23, recap)).toBeNull();
  expect(homeBubble("book-a", null, recap)).toBeNull();
  expect(homeBubble("book-a", 0, null)).toBeNull();
});

test("he stands in the hero only while it is on screen and nothing at the top is going on", () => {
  const quiet = { slots: true, live: false, doorOpen: false, callChatOpen: false };
  expect(lumenAtHome(quiet)).toBe(true);
  // No hero (another page, Settings over the home): the top centre, as everywhere.
  expect(lumenAtHome({ ...quiet, slots: false })).toBe(false);
  // A call is the circle at the top as designed; his conversations stand under him there.
  expect(lumenAtHome({ ...quiet, live: true })).toBe(false);
  expect(lumenAtHome({ ...quiet, doorOpen: true })).toBe(false);
  expect(lumenAtHome({ ...quiet, callChatOpen: true })).toBe(false);
});
