import { expect, test } from "bun:test";

import { boxTapDestination } from "../../../../src/ui/components/companion/box-destination";

test("a box tap appends to the open door before looking at a conversation behind it", () => {
  expect(boxTapDestination({ doorOpen: true, readerChatOpen: true, readingBook: true })).toBe("door-chat");
});

test("an open mark, book thread or lesson receives the cards in place", () => {
  expect(boxTapDestination({ doorOpen: false, readerChatOpen: true, readingBook: true })).toBe("reader-chat");
});

test("a bare reader opens its lesson and a shelf or settings screen opens the door", () => {
  expect(boxTapDestination({ doorOpen: false, readerChatOpen: false, readingBook: true })).toBe("open-lesson");
  expect(boxTapDestination({ doorOpen: false, readerChatOpen: false, readingBook: false })).toBe("open-door");
});
