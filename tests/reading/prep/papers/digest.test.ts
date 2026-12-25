// The digest system prompt's output-language wiring (src/reading/prep/digest.ts):
// the language is templated into the "Write the note in ___" line, so the
// prompt holds a single language directive. Run: bun test.

import { expect, test } from "bun:test";
import {
  DIGEST_READ_MAX_PAGES,
  SHORT_PAPER_MAX,
  SHORT_PAPER_MAX_TOKENS,
  buildDigestTools,
  digestSystemPrompt,
} from "../../../../src/reading/prep/papers/digest";
import { FULLTEXT_VERSION } from "../../../../src/fulltext/types";
import type { PrepPaper } from "../../../../src/reading/prep/papers/types";

const PAPER: PrepPaper = {
  slug: "world-models",
  title: "World Models",
  authors: ["A. Author"],
  year: 2024,
  arxivId: null,
  citedInChapters: [1],
  reason: "foundational reference",
  status: "done",
};

test("digestSystemPrompt writes the paper note in English by default", () => {
  const auto = digestSystemPrompt(PAPER, "A Survey");
  expect(auto).toContain("Write the note in English, 300-600 words");
});

test("digestSystemPrompt templates a set language into the paper note line", () => {
  const zh = digestSystemPrompt(PAPER, "A Survey", "", false, "zh-CN");
  expect(zh).toContain("Write the note in 简体中文, 300-600 words");
  expect(zh).not.toContain("Write the note in English");
});

test("digestSystemPrompt templates a set language into the article note line", () => {
  const ja = digestSystemPrompt(PAPER, "A Survey", "", true, "ja");
  expect(ja).toContain("日本語, 300-600 words of markdown");
  expect(ja).not.toContain("English, 300-600 words of markdown");
});

test("digest inline limits and read_pages page cap are expanded", async () => {
  expect(SHORT_PAPER_MAX).toBe(25);
  expect(SHORT_PAPER_MAX_TOKENS).toBe(32_000);
  const ft = {
    version: FULLTEXT_VERSION,
    status: "ok" as const,
    pages: Array.from({ length: DIGEST_READ_MAX_PAGES + 5 }, (_, i) => `Paper page ${i + 1}`),
    outline: [],
  };
  const readPages = buildDigestTools(ft).find((t) => t.name === "read_pages")!;
  expect(readPages.description).toContain(`at most ${DIGEST_READ_MAX_PAGES} pages`);
  const out = await readPages.execute({ from: 1, to: DIGEST_READ_MAX_PAGES + 5 });
  expect(out).toContain(`=== Page ${DIGEST_READ_MAX_PAGES} ===`);
  expect(out).not.toContain(`=== Page ${DIGEST_READ_MAX_PAGES + 1} ===`);
});
