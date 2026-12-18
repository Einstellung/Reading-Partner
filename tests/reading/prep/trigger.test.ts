// What starts preparation and which kind starts (src/reading/prep/trigger.ts).
// This is the decision about when money is spent, so every branch is pinned:
// a regression here is either a book that prepares nothing when the reader asks
// for a lecture, or a book flipped through once that quietly prepares itself.
// Run: bun test.

import { expect, test } from "bun:test";
import {
  prepTriggerDecision,
  type PrepTriggerInput,
} from "../../../src/reading/prep/trigger";

const NOTHING = { papers: false, chapters: false } as const;

function decide(over: Partial<PrepTriggerInput> = {}) {
  return prepTriggerDecision({
    trigger: "mark",
    textReady: true,
    marked: true,
    presence: { ...NOTHING, shape: "book" },
    ...over,
  });
}

test("no readable text starts nothing, whichever trigger fired", () => {
  expect(decide({ textReady: false })).toEqual({ start: false, why: "no-text" });
  expect(decide({ trigger: "entry", textReady: false })).toEqual({ start: false, why: "no-text" });
});

test("mark triggers no longer start background preparation", () => {
  expect(decide({ marked: false })).toEqual({ start: false, why: "manual-only" });
  expect(decide({ marked: true })).toEqual({ start: false, why: "manual-only" });
  expect(decide({ marked: false, presence: { papers: false, chapters: true, shape: "book" } })).toEqual({
    start: false,
    why: "manual-only",
  });
  expect(decide({ marked: true, presence: { papers: true, chapters: false, shape: "paper" } })).toEqual({
    start: false,
    why: "manual-only",
  });
});

test("explicit entry starts the run even on a document with no marks", () => {
  expect(decide({ trigger: "entry", marked: false })).toEqual({ start: true, kind: "chapters" });
});

test("explicit entry routes a paper to papers and a book to chapters", () => {
  expect(decide({ trigger: "entry", presence: { ...NOTHING, shape: "paper" } })).toEqual({
    start: true,
    kind: "papers",
  });
  expect(decide({ trigger: "entry", presence: { ...NOTHING, shape: "book" } })).toEqual({
    start: true,
    kind: "chapters",
  });
  expect(decide({ trigger: "entry", presence: { ...NOTHING, shape: "unknown" } })).toEqual({
    start: true,
    kind: "chapters",
  });
});
