// A meals turn that stops without an answer. A refusal settles in the row's
// notice, which keeps the sentence out of the next request.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { REFUSE_ROUNDS } from "../../../../src/legion/durable/contract";
import {
  holdsNoAnswer,
  refusalRow,
  replayableHistory,
} from "../../../../src/ai/turn-view/turn-rows";
import { createPlaceSession } from "../../../../src/reading/turn/place-session";
import type { ThreadMessage } from "../../../../src/ui/components/chat/types";

async function rowAfterRefusal(ts: number): Promise<ThreadMessage> {
  let rows: ThreadMessage[] = [];
  const session = createPlaceSession({
    key: "meals:refusal-test",
    surface: "info",
    assemble: async () => ({ kind: "refused", message: REFUSE_ROUNDS }),
    durable: () => undefined,
    lastLine: () => ts - 1,
    now: () => ts,
    draw: (_, next) => { rows = next; },
    file: () => {},
    streaming: () => {},
  });
  session.ask();
  await session.idle();
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

test("a refusal under a written answer is a quiet notice, not a failure", () => {
  const row: ThreadMessage = {
    role: "ai",
    text: "Here is what I found so far.",
    ts: 1,
    streaming: true,
    tools: [
      { name: "echo", label: "echoing", state: "running" },
      { name: "probe", label: "probing", state: "error" },
    ],
  };
  const next = { ...row, ...refusalRow(row, REFUSE_ROUNDS) };

  expect(next.notice).toBe(REFUSE_ROUNDS);
  // Said, not merely left unsaid: refusalRow names the mark and clears it.
  expect(next.failed).toBe(false);
  // The model's own words are left exactly as they were written.
  expect(next.text).toBe("Here is what I found so far.");
  expect(next.streaming).toBe(false);
  // The trace keeps every call: the ones that went fine are what the turn did,
  // and the one that failed is what explains the stop.
  expect(next.tools?.map((t) => t.name)).toEqual(["echo", "probe"]);
});

test("a refusal with nothing written is a notice on an empty row, not an error", async () => {
  const row = await rowAfterRefusal(1);

  expect(row.notice).toBe(REFUSE_ROUNDS);
  expect(row.text).toBe("");
  // Not red, and no Retry anywhere reads it as one.
  expect(row.failed).toBe(false);
  expect(row.notice).not.toContain("The reply failed.");
  expect(row.streaming).toBe(false);
});

// The reason the sentence may not sit in `text`: the companion assembles the
// next request from the rows on screen, so an app sentence parked there comes
// back to the model as something the assistant said.
test("a notice-only row is not replayed to the model as the assistant's words", async () => {
  const stopped = await rowAfterRefusal(2);
  const conversation: ThreadMessage[] = [
    { role: "user", text: "add this feed", ts: 1 },
    stopped,
    { role: "user", text: "try again", ts: 3 },
  ];

  const history = replayableHistory(conversation);

  expect(history).toEqual([
    { role: "user", text: "add this feed" },
    { role: "user", text: "try again" },
  ]);
  expect(history.some((m) => m.text.includes(REFUSE_ROUNDS))).toBe(false);
});

// A genuine transport failure keeps its words in `text` — and is kept out of the
// replay for the same reason: they are the app's, not the assistant's.
test("a failed row is not replayed either", () => {
  const history = replayableHistory([
    { role: "user", text: "add this feed", ts: 1 },
    { role: "ai", text: "The reply failed.", ts: 2, failed: true },
  ]);

  expect(history).toEqual([{ role: "user", text: "add this feed" }]);
});

// A fresh attempt replaces the row that stopped, the way it replaced the failed
// one before: the stop had no answer in it. A card row also has no text of its
// own and is not one of these.
test("a notice-only row is cleared by the next attempt; a card row is not", () => {
  const rows: ThreadMessage[] = [
    { role: "user", text: "add this feed", ts: 1 },
    { role: "ai", text: "", ts: 2, notice: REFUSE_ROUNDS },
    { role: "ai", text: "", ts: 3, parts: [{ type: "card", id: "c1", card: { kind: "probe" } as never }] },
    { role: "ai", text: "The reply failed.", ts: 4, failed: true },
    { role: "ai", text: "half an answ", ts: 5, streaming: true },
    { role: "ai", text: "a finished answer", ts: 6 },
  ];

  expect(rows.filter((m) => !holdsNoAnswer(m)).map((m) => m.ts)).toEqual([1, 3, 6]);
});

test("the meals assembly hands a refusal to the place session", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(read("../../../../src/ui/components/meals/use-meals-call.ts")).toContain('return { kind: "refused", message: prepared.text }');
});
