// The AI switch's state and how an answer moves it (src/platform/ai-access/decide.ts).

import { expect, test } from "bun:test";
import {
  applyAiAccessAnswer,
  NEVER_CHECKED,
  parseAccountRow,
  parseAiAccessState,
} from "../../../src/platform/ai-access/decide";

test("an unreadable or missing file is never checked, which allows", () => {
  expect(parseAiAccessState(null)).toEqual(NEVER_CHECKED);
  expect(parseAiAccessState("x")).toEqual(NEVER_CHECKED);
  expect(parseAiAccessState({ disabled: "yes" }).disabled).toBe(false);
  expect(parseAiAccessState({ disabled: true, checkedAt: 5, userId: "u" })).toEqual({
    disabled: true,
    checkedAt: 5,
    userId: "u",
  });
});

test("disabled sticks through signed-out and unreachable answers", () => {
  const off = applyAiAccessAnswer(NEVER_CHECKED, { kind: "answer", userId: "u1", disabled: true }, 10);
  expect(off).toEqual({ disabled: true, checkedAt: 10, userId: "u1" });
  expect(applyAiAccessAnswer(off, { kind: "signed-out" }, 20)).toBe(off);
  expect(applyAiAccessAnswer(off, { kind: "unreachable" }, 30)).toBe(off);
});

test("a later answer saying enabled turns it back on", () => {
  const off = { disabled: true, checkedAt: 10, userId: "u1" };
  expect(applyAiAccessAnswer(off, { kind: "answer", userId: "u1", disabled: false }, 40)).toEqual({
    disabled: false,
    checkedAt: 40,
    userId: "u1",
  });
});

test("the account row: no row allows, the flag is read, anything else is no answer", () => {
  expect(parseAccountRow([])).toEqual({ disabled: false });
  expect(parseAccountRow([{ ai_disabled: true }])).toEqual({ disabled: true });
  expect(parseAccountRow([{ ai_disabled: false }])).toEqual({ disabled: false });
  // A server that has not run the migration yet leaves the column out.
  expect(parseAccountRow([{}])).toEqual({ disabled: false });
  expect(parseAccountRow({ ai_disabled: true })).toBeNull();
  expect(parseAccountRow([{ ai_disabled: "true" }])).toBeNull();
  expect(parseAccountRow(null)).toBeNull();
});
