// The box in the companion's conversation (src/ui/components/companion/box-timeline.ts,
// docs/68 2026-10-15): which items are drawn, where among the rows, and that an
// item whose own card is already a row is not drawn twice.
// Run: scripts/t.sh tests/ui/components/companion/box-timeline.test.ts

import { expect, test } from "bun:test";

import type { BoxItem } from "../../../../src/box/types";
import {
  boxCardGesture,
  boxCardId,
  boxCardPayload,
  boxDelivery,
  itemIdOfBoxCard,
  timelineItems,
  withBoxCards,
  withBoxDeliveries,
  withLessonBoxCards,
} from "../../../../src/ui/components/companion/box-timeline";
import { cardRow } from "../../../../src/ui/components/chat/chatParts";
import type { ThreadMessage } from "../../../../src/ui/components/chat/types";

function item(id: string, over: Partial<BoxItem> = {}): BoxItem {
  return {
    id,
    boxId: `box-${id}`,
    source: "run",
    cover: `cover ${id}`,
    origin: { place: "book", bookId: "b1", threadId: "t1", page: 3 },
    needsDecision: false,
    createdAt: 100,
    state: "in-box",
    stateAt: 100,
    revision: 1,
    ...over,
  };
}

const say = (ts: number, text = `line ${ts}`, over: Partial<ThreadMessage> = {}): ThreadMessage => ({
  role: "user",
  text,
  ts,
  ...over,
});

const ids = (rows: ThreadMessage[]) =>
  rows.map((m) => {
    const card = m.parts?.find((p) => p.type === "card");
    return card && card.type === "card" ? card.id : m.ts;
  });

test("today's conversation draws every open item, oldest first; an earlier day draws none", () => {
  const items = [item("b", { createdAt: 300 }), item("a", { createdAt: 50 })];
  expect(timelineItems(items, [], true).map((one) => one.id)).toEqual(["a", "b"]);
  expect(timelineItems(items, [], false)).toEqual([]);
});

test("an intake whose card is a row is not drawn again, nor what was folded under it", () => {
  const intake = item("i", { kind: "link-intake", body: "intake-1", boxId: "run-1", needsDecision: true });
  const sameDelivery = item("r", { boxId: "run-1" });
  const other = item("o");
  const rows = [cardRow("intake-card", { kind: "link-intake", intakeId: "intake-1" }, 90)];
  expect(timelineItems([intake, sameDelivery, other], rows, true).map((one) => one.id)).toEqual(["o"]);
  // Another day's intake has no card here, and stands as a box card.
  expect(timelineItems([intake, other], [], true).map((one) => one.id)).toEqual(["i", "o"]);
});

test("cards go in at the moment their item arrived, before a row said at the same moment or later", () => {
  const rows = [say(100), say(200), say(300)];
  const items = [item("x", { createdAt: 10 }), item("y", { createdAt: 200 }), item("z", { createdAt: 900 })];
  expect(ids(withBoxCards(rows, items, {}))).toEqual([boxCardId("x"), 100, boxCardId("y"), 200, 300, boxCardId("z")]);
});

test("a card never goes below a reply being written or a queued line", () => {
  const rows = [say(100), { role: "ai" as const, text: "…", ts: 150, streaming: true }, say(160, "more", { queued: true })];
  expect(ids(withBoxCards(rows, [item("late", { createdAt: 999 })], {}))).toEqual([100, boxCardId("late"), 150, 160]);
});

test("no items hands the rows back untouched", () => {
  const rows = [say(1)];
  expect(withBoxCards(rows, [], {})).toBe(rows);
});

test("the card carries the book's name and whether it can be pressed away", () => {
  const book = boxCardPayload(item("a"), { b1: "Gödel, Escher, Bach" });
  expect(book).toMatchObject({ kind: "box-item", bookTitle: "Gödel, Escher, Bach", pinned: false });
  const intake = boxCardPayload(
    item("i", { kind: "link-intake", body: "intake-1", origin: { place: "door", date: "2026-10-14" } }),
    {},
  );
  expect(intake).toMatchObject({ bookTitle: null, pinned: true });
});

test("a box card's id names its item, and no other card's does", () => {
  expect(itemIdOfBoxCard(boxCardId("abc"))).toBe("abc");
  expect(itemIdOfBoxCard("topic-1")).toBeNull();
});

const here = { quote: "It was on a dreary night", page: 37, label: "37", key: "37:It was on" } as unknown as NonNullable<
  ThreadMessage["readingHere"]
>;

test("the lesson puts the box's cards right after the passage last brought in, oldest first", () => {
  const rows = [say(100, "old", { readingHere: here }), say(200), say(300, "new", { readingHere: here }), say(400)];
  const items = [item("late", { createdAt: 50 }), item("early", { createdAt: 10 })];
  expect(ids(withLessonBoxCards(rows, items, {}))).toEqual([100, 200, 300, boxCardId("early"), boxCardId("late"), 400]);
});

test("the lesson with no passage brought in, or an empty box, keeps its rows", () => {
  const rows = [say(100), say(200)];
  expect(withLessonBoxCards(rows, [item("a")], {})).toBe(rows);
  const brought = [say(100, "p", { readingHere: here })];
  expect(withLessonBoxCards(brought, [], {})).toBe(brought);
});

test("a gesture on a box card names its item; other cards and gone items are not the box's", () => {
  const items = [item("a")];
  expect(boxCardGesture(boxCardId("a"), { kind: "mutate", op: "box-follow" }, items)).toEqual({ kind: "follow", item: items[0] });
  expect(boxCardGesture(boxCardId("a"), { kind: "mutate", op: "box-dismiss" }, items)).toEqual({ kind: "dismiss", item: items[0] });
  expect(boxCardGesture(boxCardId("gone"), { kind: "mutate", op: "box-follow" }, items)).toBeNull();
  expect(boxCardGesture("topic-1", { kind: "mutate", op: "box-follow" }, items)).toBeNull();
  expect(boxCardGesture(boxCardId("a"), { kind: "navigate" }, items)).toBeNull();
});

test("a tap moves the unread cards to the end of the current page and preserves their order", () => {
  const rows = [say(100, "passage", { readingHere: here }), say(200)];
  const items = [item("late", { createdAt: 80 }), item("early", { createdAt: 50 })];
  const delivery = boxDelivery(rows, items, { b1: "The original book" }, new Set(), 250)!;
  const delivered = new Set(["early", "late"]);
  for (const shown of [rows, withBoxCards(rows, items, {}), withLessonBoxCards(rows, items, {})]) {
    const appended = withBoxDeliveries(shown, [delivery], delivered, new Set());
    expect(ids(appended)).toEqual([100, 200, boxCardId("early"), boxCardId("late")]);
    expect(appended[2].parts?.[0]).toMatchObject({ card: { kind: "box-item", bookTitle: "The original book" } });
  }
  expect(boxDelivery(rows, items, {}, delivered, 260)).toBeNull();
  expect(boxDelivery(rows, [], {}, new Set(), 260)).toBeNull();
});

test("seen cards stay at the tap's position as the reply settles and the reader sends again", () => {
  const working = say(200, "working", { role: "ai", streaming: true });
  const existing = [say(100), working];
  const delivery = boxDelivery(existing, [item("a")], {}, new Set(), 300)!;
  const settled = { ...working, text: "Complete reply", streaming: false };
  const rows = [existing[0], settled, say(400)];
  const delivered = new Set(["a"]);
  expect(ids(withBoxDeliveries(rows, [delivery], delivered, new Set()))).toEqual([100, 200, boxCardId("a"), 400]);
  expect(withBoxDeliveries(rows, [delivery], delivered, delivered)).toEqual(rows);
});

test("a tap excludes an intake already drawn in the real conversation and its folded items", () => {
  const intake = item("i", { kind: "link-intake", body: "intake-1", boxId: "run-1" });
  const foldedItem = item("folded", { boxId: "run-1" });
  const rows = [cardRow("intake-card", { kind: "link-intake", intakeId: "intake-1" }, 90)];
  expect(boxDelivery(rows, [intake, foldedItem], {}, new Set(), 200)).toBeNull();
});
