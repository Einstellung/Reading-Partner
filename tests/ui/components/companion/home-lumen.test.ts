// Lumen on Today's hero (src/ui/components/companion/home-lumen.ts): which card
// his bubble says, and when he stands in the hero rather than at the top.
//
// Run: bun test.

import { expect, test } from "bun:test";

import type { BoxItem } from "../../../../src/box/types";
import { homeBubble, homeBubbleLine, lumenAtHome } from "../../../../src/ui/components/companion/home-lumen";

function item(id: string, over: Partial<BoxItem> = {}): BoxItem {
  return {
    id,
    boxId: "batch-1",
    source: "turn",
    cover: `cover ${id}`,
    origin: { place: "door", date: "2026-12-03" },
    needsDecision: false,
    createdAt: 1,
    state: "in-box",
    stateAt: 1,
    revision: 1,
    ...over,
  };
}

test("the bubble says the newest card's question, whatever order the box lists them in", () => {
  const box = [
    item("a", { cover: "为什么怪物先学会说话？", createdAt: 100 }),
    item("b", { cover: "造物为什么先睁开眼睛？", createdAt: 300 }),
    item("c", { cover: "沃尔顿为什么写信？", createdAt: 200 }),
  ];
  expect(homeBubbleLine(box)).toBe("造物为什么先睁开眼睛？");
  expect(homeBubbleLine([...box].reverse())).toBe("造物为什么先睁开眼睛？");
});

test("a current reading question comes before the box, which comes before no bubble", () => {
  const doubt = { bookId: "book-a", threadId: "thread-a", page: 37, line: "Still wondering why he ran?", createdAt: 500 };
  const box = [item("recent", { cover: "A newer delivery", createdAt: 600 })];
  expect(homeBubble(doubt, box)).toEqual({ kind: "doubt", line: doubt.line, doubt });
  expect(homeBubble(null, box)).toEqual({ kind: "box", line: "A newer delivery" });
  expect(homeBubble(null, [])).toBeNull();
});

test("an empty box draws no bubble", () => {
  expect(homeBubbleLine([])).toBeNull();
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
