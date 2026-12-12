import { expect, test } from "bun:test";
import { callTranscriptWriter, type CallTranscriptDeps } from "../../../../src/soul/voice/live/call-transcript";

const book = { key: "book", threadId: "lesson" };
const door = { key: "door-2026-10-20", threadId: "d1" };

function harness(target: Parameters<typeof callTranscriptWriter>[0]) {
  const operations: unknown[][] = [];
  const rows: Parameters<CallTranscriptDeps["append"]>[2][] = [];
  const corrections: [string, string][] = [];
  const write = callTranscriptWriter(target, {
    append(key, threadId, message) {
      rows.push(message);
      operations.push(["append", key, threadId, message.id, message.text]);
    },
    patch(key, threadId, id, { text }, user) {
      const row = rows.find((candidate) => candidate.id === id);
      if (user && row?.text !== user.expectedText) return;
      if (user?.corrected) corrections.push([user.expectedText, text]);
      if (row) row.text = text;
      operations.push(["patch", key, threadId, id, text]);
    },
    preview(thread, message) {
      operations.push(["preview", thread.key, thread.threadId, message.id, message.text]);
    },
    clear(thread, id) {
      operations.push(["clear", thread.key, thread.threadId, id]);
    },
    now: () => 100,
  });
  return { operations, rows, write, corrections };
}

test("named calls keep their configured threads and share one identity across them", () => {
  const { operations, rows, write } = harness([book, door]);
  write({ key: "1:user", role: "user", text: "hello" });
  expect(rows[0]).toMatchObject({ ts: 100, voice: true });
  expect(rows[1]).toEqual(rows[0]);
  expect(operations.filter(([kind]) => kind === "append")).toEqual([
    ["append", book.key, book.threadId, rows[0].id, "hello"],
    ["append", door.key, door.threadId, rows[0].id, "hello"],
  ]);
});

test("each line is filed where it began, even if the visible conversation changes before the thread loads", async () => {
  let active = book;
  const { operations, rows, write } = harness(async () => {
    const begunAt = active;
    await Promise.resolve();
    return [begunAt];
  });
  write.preview({ key: "1:user", role: "user", text: "hel" });
  active = door;
  write({ key: "1:user", role: "user", text: "hello" });
  write({ key: "1:user", role: "user", text: "hello again" });
  write({ key: "1:ai", role: "ai", text: "hi" });
  await write.end();

  const [first, next] = rows;
  expect([first.ts, next.ts]).toEqual([100, 101]);
  expect(operations).toEqual([
    ["preview", book.key, book.threadId, first.id, "hel"],
    ["append", book.key, book.threadId, first.id, "hello"],
    ["clear", book.key, book.threadId, first.id],
    ["patch", book.key, book.threadId, first.id, "hello again"],
    ["clear", book.key, book.threadId, first.id],
    ["append", door.key, door.threadId, next.id, "hi"],
    ["clear", door.key, door.threadId, next.id],
  ]);
});

test("audio corrects the queued ASR in place and a later edit stays intact", async () => {
  const { corrections, rows, write } = harness(async () => [book]);
  write({ key: "1:user", role: "user", text: "the gray women" });
  write({ key: "1:user", role: "user", text: "The Grey Woman.", corrected: true });
  await write.end();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ ts: 100, text: "The Grey Woman." });
  expect(corrections).toEqual([["the gray women", "The Grey Woman."]]);

  const edited = harness([book]);
  edited.write({ key: "1:user", role: "user", text: "the gray women" });
  edited.rows[0]!.text = "My own edit.";
  edited.write({ key: "1:user", role: "user", text: "The Grey Woman.", corrected: true });
  expect(edited.rows[0]?.text).toBe("My own edit.");
  expect(edited.corrections).toEqual([]);
});

test("unsettled speech is visible but never filed when the call ends", async () => {
  const { operations, rows, write } = harness(async () => [book]);
  write.preview({ key: "1:user", role: "user", text: "hel" });
  await write.end();
  expect(rows).toEqual([]);
  expect(operations.map(([kind]) => kind)).toEqual(["preview", "clear"]);
});
