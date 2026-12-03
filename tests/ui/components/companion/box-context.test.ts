import { expect, test } from "bun:test";

import { replayableHistory } from "../../../../src/ai/turn-view/turn-rows";
import { readBoxCardContext } from "../../../../src/box/card-context";
import type { BoxItem } from "../../../../src/box/types";
import { demoBoxAnswer } from "../../../../src/demo/ai";
import { bookHistoryFromFile } from "../../../../src/reading/turn/durable-book";
import { rehydrateMessage } from "../../../../src/ui/components/chat/chatParts";
import { boxCardContext } from "../../../../src/ui/components/companion/box-context";
import { boxDeliveryRows } from "../../../../src/ui/components/companion/box-timeline";

const item: BoxItem = {
  id: "creature",
  boxId: "delivery",
  source: "turn",
  cover: "造物为什么先睁开眼睛？",
  body: "雪莱让眼睛先睁开，接着才写呼吸和四肢抽动。",
  origin: { place: "book", bookId: "frank", threadId: "ai-pen", annotationId: "mark", page: 37 },
  state: "in-box",
  needsDecision: false,
  createdAt: 10,
  stateAt: 10,
  revision: 1,
};

test("the delivered card and source passage reach the door and book models after rehydration", () => {
  const mark = { id: "mark", type: "underline", quote: { exact: "I saw the dull yellow eye\nof the creature open." } };
  const context = boxCardContext(item, "Frankenstein", mark);
  const [{ message }] = boxDeliveryRows([], {
    items: [item],
    titles: { frank: "Frankenstein" },
    contexts: { [item.id]: context },
  }, 20);
  const restored = JSON.parse(JSON.stringify(message)) as typeof message;
  const row = rehydrateMessage(restored);
  expect(row.parts).toEqual([{ type: "card", id: "box:creature", card: { kind: "box-item", item, bookTitle: "Frankenstein", pinned: false } }]);
  const expected = {
    title: item.cover,
    body: item.body,
    book: "Frankenstein",
    page: 37,
    passage: mark.quote.exact,
  };
  expect(readBoxCardContext(replayableHistory([row])[0].text)).toEqual(expected);
  const bookHistory = bookHistoryFromFile([restored]);
  expect(readBoxCardContext(bookHistory[bookHistory.length - 1].text)).toEqual(expected);
  const question = "讲讲这张卡片";
  const reply = demoBoxAnswer([
    { role: "assistant", content: [{ type: "text", text: restored.text }] },
    { role: "user", content: question },
  ], question);
  expect(reply).toContain(item.cover);
  expect(reply).toContain(item.body!);
  expect(reply).toContain("Frankenstein");
  expect(reply).toContain("dull yellow eye of the creature");
});

test("older box items can recover their body and use legacy annotation text", () => {
  const old = { ...item, body: undefined, origin: { place: "book", bookId: "frank", threadId: "ai-pen" } } as const;
  const mark = { id: "mark", type: "underline", position: { pageIndex: 2 }, text: "  The original passage. ", comment: "A note" };
  expect(boxCardContext(old, undefined, mark, "The original reply")).toEqual({
    title: item.cover,
    body: "The original reply",
    book: "frank",
    page: 3,
    passage: "The original passage.",
  });
});
