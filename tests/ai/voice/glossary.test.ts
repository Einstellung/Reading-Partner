// Unit tests for voice glossary helpers (src/ai/voice/glossary.ts). Run: bun test.

import { expect, test } from "bun:test";
import { buildGlossary, glossaryTerms } from "../../../src/ai/voice/glossary";

test("buildGlossary joins the title and outline titles, de-duplicated", () => {
  const g = buildGlossary({
    title: "Attention Is All You Need",
    outline: [{ title: "Introduction" }, { title: "Attention" }, { title: "Introduction" }],
  });
  expect(g).toBe("Attention Is All You Need; Introduction; Attention");
});

test("buildGlossary stays within the ~300 char cap", () => {
  const outline = Array.from({ length: 100 }, (_, i) => ({ title: `Chapter number ${i}` }));
  const g = buildGlossary({ title: "Book", outline });
  expect(g.length).toBeLessThanOrEqual(300);
});

test("buildGlossary is empty when there is no book", () => {
  expect(buildGlossary({})).toBe("");
  expect(buildGlossary({ title: null, outline: [] })).toBe("");
});

// The same list in the other shape: native recognizers take the terms themselves
// as contextualStrings (docs/15), so the two must be the one list under the one cap.
test("glossaryTerms is what buildGlossary joins", () => {
  const source = {
    title: "Attention Is All You Need",
    outline: Array.from({ length: 100 }, (_, i) => ({ title: `Chapter number ${i}` })),
  };
  expect(glossaryTerms({ title: "Book", outline: [{ title: "One" }, { title: "One" }] })).toEqual([
    "Book",
    "One",
  ]);
  expect(glossaryTerms(source).join("; ")).toBe(buildGlossary(source));
  expect(glossaryTerms({})).toEqual([]);
});
