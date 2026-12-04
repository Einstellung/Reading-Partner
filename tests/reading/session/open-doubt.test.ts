import { expect, test } from "bun:test";

import type { Thread, ThreadMessage } from "../../../src/platform/app/threads";
import {
  OPEN_DOUBT_IDLE_MS,
  OPEN_DOUBT_TTL_MS,
  openDoubtDue,
  openDoubtInput,
  openDoubtPrompt,
  openDoubtRevision,
  parseOpenDoubtCheck,
  parseOpenDoubtLine,
  recentDiscussion,
  validOpenDoubt,
} from "../../../src/reading/session/open-doubt";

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
  const stale = thread("four", [reader("How did the protocol change?", now - OPEN_DOUBT_TTL_MS - 1)]);

  expect(recentDiscussion([stale, prior, quoted, latest], now)).toEqual({ thread: latest, readerIndex: 1 });
  expect(recentDiscussion([stale, quoted], now)).toBeNull();
  expect(JSON.parse(openDoubtInput(latest, 1))).toEqual([
    { speaker: "quoted passage", text: "Passage about majorities" },
    { speaker: "reader", text: "Why do we still need a quorum?" },
    { speaker: "Lumen", text: "A majority prevents two leaders. The failure case is still to explain." },
  ]);
  expect(openDoubtPrompt("zh-CN")).toContain("at most 30 characters");
  expect(openDoubtPrompt("en")).toContain("at most 90 characters");
});

test("one short plain sentence, none, and malformed replies have separate outcomes", () => {
  expect(parseOpenDoubtLine(" Still wondering why Dr. Smith needs a quorum? \n", "en")).toBe("Still wondering why Dr. Smith needs a quorum?");
  expect(parseOpenDoubtLine("还在想维克多为什么一看到它睁眼就逃走吗？", "zh-CN")).toBe("还在想维克多为什么一看到它睁眼就逃走吗？");
  expect(parseOpenDoubtLine(" NONE\n", "en")).toBeNull();
  expect(parseOpenDoubtLine("", "en")).toBeUndefined();
  expect(parseOpenDoubtLine("Still wondering?\nA reply.", "en")).toBeUndefined();
  expect(parseOpenDoubtLine("It is open. We can continue.", "en")).toBeUndefined();
  expect(parseOpenDoubtLine("还在想吗？我们接着说。", "zh-CN")).toBeUndefined();
  expect(parseOpenDoubtLine(`${"字".repeat(30)}？`, "zh-CN")).toBeUndefined();
  expect(parseOpenDoubtLine(`${"a".repeat(89)}?`, "en")).toHaveLength(90);
  expect(parseOpenDoubtLine(`${"a".repeat(90)}?`, "en")).toBeUndefined();
});

test("checks become stale because of age, a different hero or language, or a changed discussion", async () => {
  const discussion = thread("thread-37", [reader("Why do we need a quorum?", now - 80)]);
  const revision = await openDoubtRevision(discussion);
  const doubt = { bookId: "book-a", threadId: discussion.id, page: 37, line: "Still wondering why we need a quorum?", createdAt: now };
  const check = { threadId: discussion.id, revision, locale: "en" as const, doubt };
  expect(parseOpenDoubtCheck(check)).toEqual(check);
  expect(parseOpenDoubtCheck({ ...check, doubt: { ...doubt, page: 0 } })).toBeNull();
  expect(parseOpenDoubtCheck({ ...check, doubt: { ...doubt, threadId: "wrong" } })).toBeNull();
  expect(validOpenDoubt(check, "book-a", "en", revision, now + OPEN_DOUBT_TTL_MS - 1)).toEqual(doubt);
  expect(validOpenDoubt(check, "book-a", "en", revision, now + OPEN_DOUBT_TTL_MS)).toBeNull();
  expect(validOpenDoubt(check, "book-b", "en", revision, now)).toBeNull();
  expect(validOpenDoubt(check, "book-a", "fr", revision, now)).toBeNull();
  expect(validOpenDoubt(check, "book-a", "en", null, now)).toBeNull();
  expect(validOpenDoubt({ threadId: check.threadId, revision, locale: "en" }, "book-a", "en", revision, now)).toBeNull();
  discussion.messages.push(lumen("A shared voter makes the two possible majorities overlap.", now));
  expect(validOpenDoubt(check, "book-a", "en", await openDoubtRevision(discussion), now)).toBeNull();
  discussion.messages = [reader("Which majority do we need?", now - 80)];
  expect(validOpenDoubt(check, "book-a", "en", await openDoubtRevision(discussion), now)).toBeNull();
});

test("checking is due on reader exit or after a real discussion has been idle", () => {
  const due = (lastActivity: number | null, left = false, enabled = true) =>
    openDoubtDue({ lastActivity, left, enabled, now });
  expect(due(null)).toBe(false);
  expect(due(now - OPEN_DOUBT_IDLE_MS + 1)).toBe(false);
  expect(due(now - OPEN_DOUBT_IDLE_MS)).toBe(true);
  expect(due(now, true)).toBe(true);
  expect(due(now - OPEN_DOUBT_IDLE_MS, false, false)).toBe(false);
  expect(due(now, true, false)).toBe(false);
});
