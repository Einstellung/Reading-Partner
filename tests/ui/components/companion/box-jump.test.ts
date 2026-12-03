import { expect, test } from "bun:test";

import {
  doorFocusKey,
  doorFocusSelector,
  lessonBoxCitation,
  intakeBoxDestination,
} from "../../../../src/ui/components/companion/box-jump";


const MARK_ORIGIN = { place: "book", bookId: "b1", threadId: "t1", annotationId: "a1", page: 10 } as const;

test("a lesson card uses the mark's current page and exact quote", () => {
  const mark = {
    id: "a1",
    type: "underline",
    position: { pageIndex: 36 },
    quote: { exact: "The whole\nmarked sentence." },
    text: "The marked sentence",
  };
  expect(lessonBoxCitation(MARK_ORIGIN, "b1", new Map([[mark.id, mark]]))).toEqual({
    kind: "page",
    page: 37,
    quote: "The whole\nmarked sentence.",
  });
});

test("a lesson card can use legacy mark text but never its comment", () => {
  const mark = { id: "a1", type: "highlight", position: { pageIndex: 0 }, comment: "My note" };
  expect(lessonBoxCitation(MARK_ORIGIN, "b1", new Map([[mark.id, { ...mark, text: "Original text" }]]))).toEqual({
    kind: "page",
    page: 1,
    quote: "Original text",
  });
  expect(lessonBoxCitation(MARK_ORIGIN, "b1", new Map([[mark.id, mark]]))).toEqual({ kind: "page", page: 1 });
});

test("a lesson card can uncover its page when it has no on-page quote", () => {
  const chatMark = {
    id: "a1",
    type: "underline",
    chatAnchor: { threadId: "t1", messageTs: 15, text: "Chat text", occurrence: 0, pen: "underline" as const },
  };
  expect(lessonBoxCitation(MARK_ORIGIN, "b1", new Map())).toEqual({ kind: "page", page: 10 });
  expect(lessonBoxCitation(MARK_ORIGIN, "b1", new Map([[chatMark.id, chatMark]]))).toEqual({ kind: "page", page: 10 });
  expect(lessonBoxCitation({ ...MARK_ORIGIN, annotationId: undefined }, "b1", new Map())).toEqual({ kind: "page", page: 10 });
});

test("a lesson card can only uncover a location in the open document", () => {
  expect(lessonBoxCitation(MARK_ORIGIN, "b2", new Map())).toBeNull();
  expect(lessonBoxCitation({ ...MARK_ORIGIN, page: undefined }, "b1", new Map())).toBeNull();
  expect(lessonBoxCitation({ ...MARK_ORIGIN, page: 0 }, "b1", new Map())).toBeNull();
  expect(lessonBoxCitation({ place: "door", date: "2026-10-09" }, "b1", new Map())).toBeNull();
});

test("only a pinned intake opens its original door conversation", () => {
  const origin = { place: "door", date: "2026-10-09" } as const;
  expect(intakeBoxDestination({ origin, kind: "link-intake", body: "intake-1" })).toEqual({
    date: origin.date,
    focus: { intakeId: "intake-1" },
  });
  expect(intakeBoxDestination({ origin, kind: "ingest-url", body: "failed" })).toBeNull();
  expect(intakeBoxDestination({ origin: MARK_ORIGIN })).toBeNull();
});

test("a pinned intake opens at its card's escaped attribute", () => {
  expect(doorFocusSelector({ intakeId: 'a"b' })).toBe('[data-intake-id="a\\"b"]');
  expect(doorFocusKey({ intakeId: "in-1" })).toBe("intake:in-1");
  expect(doorFocusKey(undefined)).toBe("");
});
