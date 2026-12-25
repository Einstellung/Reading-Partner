// Unit tests for the chapter-spine prompt builders
// (src/reading/prep/chapters/chapter.ts): the chat thread block (in-range
// filtering, roles, clipping, caps, empty case) and the system prompt it goes
// into. Run: bun test.

import { expect, test } from "bun:test";
import {
  CHAPTER_READ_MAX_PAGES,
  INLINE_CHAPTER_MAX_PAGES,
  buildChapterTools,
  chapterSystemPrompt,
  formatChatThreads,
  inlineChapterText,
  runSpineChapter,
  type ChatThread,
} from "../../../../src/reading/prep/chapters/chapter";
import { FULLTEXT_VERSION, type Fulltext } from "../../../../src/fulltext/types";
import type { BookChapter } from "../../../../src/reading/chapters";
import type { SpineChapter } from "../../../../src/reading/prep/chapters/types";

function thread(page: number, createdAt: number, msgs: [ChatThread["messages"][number]["role"], string][]): ChatThread {
  return { page, createdAt, messages: msgs.map(([role, text]) => ({ role, text })) };
}

test("formatChatThreads keeps only threads in range, tagged by role and page", () => {
  const out = formatChatThreads(
    [
      thread(5, 1, [["user", "why is this?"], ["ai", "because X"]]),
      thread(20, 2, [["user", "out of range"]]),
      thread(2, 3, [["user", "before range"]]),
    ],
    3,
    10,
  );
  expect(out).toContain("[p.5]");
  expect(out).toContain("reader: why is this?");
  expect(out).toContain("assistant: because X");
  expect(out).not.toContain("out of range");
  expect(out).not.toContain("before range");
});

test("formatChatThreads returns empty string when nothing is in range", () => {
  expect(formatChatThreads([thread(1, 1, [["user", "hi"]])], 5, 9)).toBe("");
  expect(formatChatThreads([], 1, 100)).toBe("");
});

test("formatChatThreads drops empty and whitespace-only messages and threads", () => {
  const out = formatChatThreads(
    [
      thread(4, 1, [["user", "   "], ["ai", ""]]),
      thread(4, 2, [["user", "real question"], ["ai", "  "]]),
    ],
    1,
    10,
  );
  // The all-empty thread contributes nothing; only the real message survives.
  expect(out).toBe("[p.4]\nreader: real question");
});

test("formatChatThreads clips a long message", () => {
  const long = "word ".repeat(400).trim(); // ~2000 chars
  const out = formatChatThreads([thread(3, 1, [["ai", long]])], 1, 5);
  expect(out).toContain("…");
  expect(out.length).toBeLessThan(long.length);
});

test("formatChatThreads keeps only the last 6 messages of a thread", () => {
  const msgs = Array.from({ length: 10 }, (_, i): [ChatThread["messages"][number]["role"], string] => [
    i % 2 === 0 ? "user" : "ai",
    `m${i}`,
  ]);
  const out = formatChatThreads([thread(2, 1, msgs)], 1, 5);
  expect(out).not.toContain("m3");
  expect(out).toContain("m4");
  expect(out).toContain("m9");
  expect(out.match(/^(reader|assistant):/gm)?.length).toBe(6);
});

test("formatChatThreads trims oldest threads first past the total cap", () => {
  // Six ~600-char messages per thread (each near the per-message clip) make a
  // block of ~3.6k chars, so the ~8k total cap admits two threads, not three.
  const bulky = (marker: string): ChatThread["messages"] =>
    Array.from({ length: 6 }, (_, i): ChatThread["messages"][number] => ({
      role: i % 2 === 0 ? "user" : "ai",
      text: `${i === 0 ? marker + " " : ""}${"x".repeat(560)}`,
    }));
  const out = formatChatThreads(
    [
      { page: 2, createdAt: 1, messages: bulky("OLDEST") },
      { page: 2, createdAt: 3, messages: bulky("NEWEST") },
      { page: 2, createdAt: 2, messages: bulky("MIDDLE") },
    ],
    1,
    5,
  );
  expect(out).toContain("NEWEST");
  expect(out).toContain("MIDDLE");
  expect(out).not.toContain("OLDEST");
});

const CHAPTER: SpineChapter = {
  index: 2,
  title: "Method",
  startPage: 4,
  endPage: 9,
  status: "pending",
};

test("chapterSystemPrompt embeds the chat block as an emphasis signal only", () => {
  const chats = formatChatThreads([thread(5, 1, [["user", "note this down"], ["ai", "here is the idea"]])], 4, 9);
  const prompt = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER, chats });
  expect(prompt).toContain("here is the idea");
  expect(prompt).toContain("[p.5]");
  expect(prompt).toMatch(/emphasis signal only/);
  // The spine is written from the book, so a conversation is never carried into it.
  expect(prompt).toMatch(/Do not quote them and do not carry their content/);
});

test("chapterSystemPrompt omits the chat instruction when there are no chats", () => {
  const prompt = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER, chats: "" });
  expect(prompt).not.toMatch(/emphasis signal only/);
});

test("chapterSystemPrompt asks for the six dossier sections", () => {
  const prompt = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER });
  for (const section of [
    "## Covers",
    "## Builds on",
    "## Introduces",
    "## Landmarks",
    "## Mechanisms & Counter-intuitions",
    "## Cases, Data & Limits",
  ]) {
    expect(prompt).toContain(section);
  }
  // Written for the companion, not for the reader.
  expect(prompt).toMatch(/read by that companion, not by a person/);
});

// Chapters are written in parallel, so "builds on" cannot be read off the spines
// written before this one; the chapter table is what makes the numbering real.
test("chapterSystemPrompt carries the chapter table with this chapter marked", () => {
  const table: BookChapter[] = [
    { index: 1, title: "Setup", startPage: 1, endPage: 3 },
    { index: 2, title: "Method", startPage: 4, endPage: 9 },
    { index: 3, title: "Results", startPage: 10, endPage: 20 },
  ];
  const prompt = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER, chapters: table });
  expect(prompt).toContain("  ch.1 Setup — p.1-3");
  expect(prompt).toContain("> ch.2 Method — p.4-9");
  expect(prompt).toContain("  ch.3 Results — p.10-20");
});

test("chapterSystemPrompt templates the output language into the write line, English by default", () => {
  const pinned = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER, aiLanguage: "fr" });
  // The language is templated into the one "write it in ___" line, not appended.
  expect(pinned).toContain("write it in Français as markdown");
  expect(pinned).not.toContain("write it in English as markdown");
  expect(pinned).not.toContain("must be written in");
  // Default and explicit auto both keep the English line and add no second directive.
  const def = chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER });
  expect(def).toContain("write it in English as markdown");
  expect(def).not.toContain("must be written in");
  expect(
    chapterSystemPrompt({ bookName: "Book", chapter: CHAPTER, aiLanguage: "auto" }),
  ).toContain("write it in English as markdown");
});

function makeFt(count: number, body = (p: number) => `Page ${p} content.`): Fulltext {
  return {
    version: FULLTEXT_VERSION,
    status: "ok",
    pages: Array.from({ length: count }, (_, i) => body(i + 1)),
    outline: [],
  };
}

test("inlineChapterText respects page and token limits", () => {
  expect(inlineChapterText(makeFt(5), { ...CHAPTER, startPage: 1, endPage: 5 })).toContain("=== Page 5 ===");
  expect(
    inlineChapterText(makeFt(INLINE_CHAPTER_MAX_PAGES + 1), {
      ...CHAPTER,
      startPage: 1,
      endPage: INLINE_CHAPTER_MAX_PAGES + 1,
    }),
  ).toBeNull();
  expect(
    inlineChapterText(
      makeFt(40, () => "x".repeat(4000)),
      { ...CHAPTER, startPage: 1, endPage: 40 },
    ),
  ).toBeNull();
});

test("buildChapterTools read_pages returns up to CHAPTER_READ_MAX_PAGES per call", async () => {
  const ft = makeFt(CHAPTER_READ_MAX_PAGES + 5);
  const tools = buildChapterTools({
    fulltext: ft,
    figures: [],
    modelSupportsImages: false,
    renderImage: async () => null,
  });
  const readPages = tools.find((t) => t.name === "read_pages")!;
  expect(readPages.description).toContain(`at most ${CHAPTER_READ_MAX_PAGES} pages`);
  const out = await readPages.execute({ from: 1, to: CHAPTER_READ_MAX_PAGES + 5 });
  expect(out).toContain(`=== Page ${CHAPTER_READ_MAX_PAGES} ===`);
  expect(out).not.toContain(`=== Page ${CHAPTER_READ_MAX_PAGES + 1} ===`);
});

test("runSpineChapter uses single-shot inline call when chapter fits and has no figure tool", async () => {
  const ft = makeFt(3);
  const calls: { text: string; systemPrompt?: string }[] = [];
  let chars = 0;
  const note = await runSpineChapter({
    bookName: "Oceans",
    chapter: { ...CHAPTER, startPage: 1, endPage: 3 },
    tools: buildChapterTools({
      fulltext: ft,
      figures: [],
      modelSupportsImages: false,
      renderImage: async () => null,
    }),
    model: { providerId: "openai", modelId: "gpt-6.1-terra" },
    fulltext: ft,
    onProgress: (n) => (chars = n),
    stream: async (opts) => {
      calls.push({ text: opts.messages[0]?.text ?? "", systemPrompt: opts.systemPrompt });
      opts.onDelta("  Inline spine.  ");
      opts.onDone("  Inline spine.  ");
    },
  });
  expect(note).toBe("Inline spine.");
  expect(chars).toBeGreaterThan(0);
  expect(calls).toHaveLength(1);
  expect(calls[0].text).toContain("Page 3 content.");
  expect(calls[0].systemPrompt).toContain("provided below");
});
