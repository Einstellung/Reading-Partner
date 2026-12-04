// The lines on the Today screen (src/ui/components/shelf/today.ts). Every one is
// derived from something already on disk or the device's clock, so every one of
// them is assertable. Run: bun test.

import { expect, test } from "bun:test";
import {
  greetingKey,
  heroEyebrow,
  heroFigures,
  heroFiguresLabel,
} from "../../../../src/ui/components/shelf/today";

test("the greeting follows the hour: morning from five, afternoon from noon, evening from six", () => {
  expect(greetingKey(5)).toBe("shell.today.morning");
  expect(greetingKey(11)).toBe("shell.today.morning");
  expect(greetingKey(12)).toBe("shell.today.afternoon");
  expect(greetingKey(17)).toBe("shell.today.afternoon");
  expect(greetingKey(18)).toBe("shell.today.evening");
  expect(greetingKey(23)).toBe("shell.today.evening");
  // Past midnight it is still the evening's greeting, not the morning's.
  expect(greetingKey(0)).toBe("shell.today.evening");
  expect(greetingKey(4)).toBe("shell.today.evening");
});

test("the eyebrow is the day as the locale writes it, then the greeting", () => {
  expect(heroEyebrow(new Date(2026, 11, 3, 20, 15))).toBe("Thursday, December 3 · Good evening");
  expect(heroEyebrow(new Date(2026, 11, 4, 9, 0))).toBe("Friday, December 4 · Good morning");
});

test("the figures are the page, the length and how far in", () => {
  expect(heroFigures({ page: 37, pages: 165, marks: 1 })).toEqual({ page: 37, pages: 165, progress: 37 / 165 });
});

// The reading position comes from one file and the length from another; a book
// read for the first time can have the first without the second.
test("a page with no known length is the page alone, with no bar", () => {
  expect(heroFigures({ page: 4, marks: 0 })).toEqual({ page: 4, pages: null, progress: null });
});

test("a book never opened has no figures, and no length without a page", () => {
  expect(heroFigures(undefined)).toEqual({ page: null, pages: null, progress: null });
  expect(heroFigures({ pages: 300, marks: 2 })).toEqual({ page: null, pages: null, progress: null });
});

test("a position past the end shows the last page and a full bar", () => {
  expect(heroFigures({ page: 400, pages: 165, marks: 0 })).toEqual({ page: 165, pages: 165, progress: 1 });
});

test("the figures read out as one phrase", () => {
  expect(heroFiguresLabel({ page: 37, pages: 165, progress: 0.2 })).toBe("p. 37 of 165");
  expect(heroFiguresLabel({ page: 4, pages: null, progress: null })).toBe("p. 4");
  expect(heroFiguresLabel({ page: null, pages: null, progress: null })).toBeNull();
});
