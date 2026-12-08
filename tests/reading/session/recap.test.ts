import { expect, test } from "bun:test";

import type { Thread, ThreadMessage } from "../../../src/platform/app/threads";
import {
  RECAP_IDLE_MS,
  RECAP_TTL_MS,
  parseRecapCheck,
  parseRecapTopic,
  recapDue,
  recapInput,
  recapPrompt,
  recapRevision,
  recentDiscussion,
  validRecap,
} from "../../../src/reading/session/recap";

const now = 1_800_000_000_000;
const reader = (text: string, ts: number): ThreadMessage => ({ role: "user", text, ts });
const lumen = (text: string, ts: number): ThreadMessage => ({ role: "ai", text, ts });
const thread = (id: string, messages: ThreadMessage[]): Thread => ({
  id, annotationId: "", path: "book-a", createdAt: now - 300, messages,
});

test("the latest actual reader message chooses the discussion, with Lumen's relevant replies", () => {
  const prior = thread("one", [
    reader("What is a term?", now - 120),
    lumen("Can a follower start an election?", now - 10),
  ]);
  const latest = thread("two", [
    { ...reader("Passage about majorities", now - 110), readingHere: { key: "passage", page: 37, quote: "Passage", label: null, chapter: null } },
    reader("Why do we still need a quorum?", now - 90),
    lumen("A majority prevents two leaders. The failure case is still to explain.", now - 80),
  ]);
  const quoted = thread("three", [
    { ...latest.messages[0], ts: now - 1 },
    reader("   ", now),
  ]);
  const stale = thread("four", [reader("How did the protocol change?", now - RECAP_TTL_MS - 1)]);

  expect(recentDiscussion([stale, prior, quoted, latest], now)).toEqual({ thread: latest, readerIndex: 1 });
  expect(recentDiscussion([stale, quoted], now)).toBeNull();
  expect(JSON.parse(recapInput(latest, 1))).toEqual([
    { speaker: "quoted passage", text: "Passage about majorities" },
    { speaker: "reader", text: "Why do we still need a quorum?" },
    { speaker: "Lumen", text: "A majority prevents two leaders. The failure case is still to explain." },
  ]);
  expect(recapPrompt("zh-CN")).toContain("at most 12 characters");
  expect(recapPrompt("ja")).toContain("at most 12 characters");
  expect(recapPrompt("en")).toContain("at most 32 characters");
});

test("a short plain noun phrase, none, and contract breaches have separate outcomes", () => {
  expect(parseRecapTopic(" 特征值和特征向量 \n", "zh-CN")).toBe("特征值和特征向量");
  expect(parseRecapTopic("eigenvalues and eigenvectors", "en")).toBe("eigenvalues and eigenvectors");
  expect(parseRecapTopic("Raft's leader election (quorums)", "en")).toBe("Raft's leader election (quorums)");
  expect(parseRecapTopic(" NONE\n", "en")).toBeNull();
  expect(parseRecapTopic("", "en")).toBeUndefined();
  // Too long: 12 CJK characters, 32 elsewhere.
  expect(parseRecapTopic("字".repeat(12), "zh-CN")).toHaveLength(12);
  expect(parseRecapTopic("字".repeat(13), "zh-CN")).toBeUndefined();
  expect(parseRecapTopic("a".repeat(32), "en")).toHaveLength(32);
  expect(parseRecapTopic("a".repeat(33), "en")).toBeUndefined();
  // Sentences, questions, lines, quoting and markup.
  expect(parseRecapTopic("维克多为什么逃走？", "zh-CN")).toBeUndefined();
  expect(parseRecapTopic("We talked about quorums.", "en")).toBeUndefined();
  expect(parseRecapTopic("特征值，特征向量。", "zh-CN")).toBeUndefined();
  expect(parseRecapTopic("quorums\nand terms", "en")).toBeUndefined();
  expect(parseRecapTopic("「特征值」", "zh-CN")).toBeUndefined();
  expect(parseRecapTopic('"quorums"', "en")).toBeUndefined();
  expect(parseRecapTopic("**quorums**", "en")).toBeUndefined();
  expect(parseRecapTopic("- quorums", "en")).toBeUndefined();
  // No LaTeX: the bubble is plain text.
  expect(parseRecapTopic("$Av = \\lambda v$", "en")).toBeUndefined();
  expect(parseRecapTopic("\\lambda 的含义", "zh-CN")).toBeUndefined();
});

test("checks become stale because of age, a different hero or language, or a changed discussion", async () => {
  const discussion = thread("thread-37", [reader("Why do we need a quorum?", now - 80)]);
  const revision = await recapRevision(discussion);
  const recap = { bookId: "book-a", threadId: discussion.id, topic: "why elections need a quorum", createdAt: now };
  const check = { threadId: discussion.id, revision, locale: "en" as const, recap };
  expect(parseRecapCheck(check)).toEqual(check);
  expect(parseRecapCheck({ ...check, recap: { ...recap, topic: "Why do elections need a quorum?" } })).toBeNull();
  expect(parseRecapCheck({ ...check, recap: { ...recap, threadId: "wrong" } })).toBeNull();
  expect(parseRecapCheck({ ...check, locale: "xx" })).toBeNull();
  expect(validRecap(check, "book-a", "en", revision, now + RECAP_TTL_MS - 1)).toEqual(recap);
  expect(validRecap(check, "book-a", "en", revision, now + RECAP_TTL_MS)).toBeNull();
  expect(validRecap(check, "book-b", "en", revision, now)).toBeNull();
  expect(validRecap(check, "book-a", "fr", revision, now)).toBeNull();
  expect(validRecap(check, "book-a", "en", null, now)).toBeNull();
  expect(validRecap({ threadId: check.threadId, revision, locale: "en" }, "book-a", "en", revision, now)).toBeNull();
  discussion.messages.push(lumen("A shared voter makes the two possible majorities overlap.", now));
  expect(validRecap(check, "book-a", "en", await recapRevision(discussion), now)).toBeNull();
  discussion.messages = [reader("Which majority do we need?", now - 80)];
  expect(validRecap(check, "book-a", "en", await recapRevision(discussion), now)).toBeNull();
});

test("checking is due on reader exit or after a real discussion has been idle", () => {
  const due = (lastActivity: number | null, left = false, enabled = true) =>
    recapDue({ lastActivity, left, enabled, now });
  expect(due(null)).toBe(false);
  expect(due(now - RECAP_IDLE_MS + 1)).toBe(false);
  expect(due(now - RECAP_IDLE_MS)).toBe(true);
  expect(due(now, true)).toBe(true);
  expect(due(now - RECAP_IDLE_MS, false, false)).toBe(false);
  expect(due(now, true, false)).toBe(false);
});
