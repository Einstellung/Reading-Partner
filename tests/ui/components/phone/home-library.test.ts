// The phone home's topic covers (src/ui/components/phone/home-library.ts).

import { expect, test } from "bun:test";
import type { Topic } from "../../../../src/platform/app/topics";
import { homeTopics, libraryTotalsLine } from "../../../../src/ui/components/phone/home-library";

const topic = (id: string, createdAt: number, files = 1): Topic => ({
  id,
  name: id,
  createdAt,
  files: Array.from({ length: files }, (_, i) => ({ path: `${id}/${i}.epub`, name: `${i}.epub`, addedAt: 0, hash: `${id}-${i}` })),
});

test("four covers, the newest topics first", () => {
  const topics = [topic("a", 1), topic("b", 5), topic("c", 3), topic("d", 4), topic("e", 2)];
  expect(homeTopics(topics).map((t) => t.id)).toEqual(["b", "d", "c", "e"]);
  expect(homeTopics([])).toEqual([]);
});

test("the All topics row counts topics and books, or says there are none", () => {
  expect(libraryTotalsLine([topic("a", 1, 2), topic("b", 2, 1)])).toBe("2 topics · 3 books");
  expect(libraryTotalsLine([])).toBe("No topics yet");
});
