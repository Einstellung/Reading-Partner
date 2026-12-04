import { expect, test } from "bun:test";
import type { FileRef } from "../../../../src/platform/app/topics";
import {
  asksForCoverImage,
  cardTints,
  COVER_TINTS,
  coverTint,
  coverTitleLines,
  coverTitleLang,
  coverTitleFitCqi,
  cardTitleFitCqi,
} from "../../../../src/ui/components/shelf/typeset-cover";
import { coverTiles } from "../../../../src/ui/components/shelf/topic-shelf";

function file(path: string, name = path, hash?: string): FileRef {
  return { path, name, addedAt: 0, ...(hash ? { hash } : {}) };
}

test("a PDF is set in type without asking for an image; an EPUB is asked", () => {
  expect(asksForCoverImage(file("library/abc.pdf"))).toBe(false);
  expect(asksForCoverImage(file("/Users/me/Books/Paper.PDF"))).toBe(false);
  expect(asksForCoverImage(file("library/abc.epub"))).toBe(true);
  // A name that says neither is asked; the answer decides.
  expect(asksForCoverImage(file("/inbox/untitled"))).toBe(true);
});

test("a book keeps its tint by its id, whatever it is called", () => {
  const a = file("library/h1.pdf", "Moby-Dick", "h1");
  expect(coverTint(a)).toBe(coverTint({ ...a }));
  expect(coverTint(a)).toBe(coverTint({ ...a, name: "Moby Dick (renamed)" }));
  // Never opened, so no id: the name decides.
  expect(coverTint(file("x.pdf", "读书分享准备"))).toBe(coverTint(file("y.pdf", "读书分享准备")));
});

test("the tints spread over a shelf", () => {
  const keys = ["a", "b", "c", "d", "e", "f", "g", "h", "读书分享准备", "𝕏 notes"];
  const tints = keys.map((k) => coverTint({ name: k }));
  for (const tint of tints) expect(COVER_TINTS).toContain(tint);
  expect(new Set(tints).size).toBeGreaterThan(2);
});

test("the books in one card wear different tints, whatever order they are shown in", () => {
  // Four ids that all hash to one tint on their own.
  const target = coverTint({ name: "", hash: "seed" });
  const ids: string[] = [];
  for (let i = 0; ids.length < 4; i++) {
    if (coverTint({ name: "", hash: `id${i}` }) === target) ids.push(`id${i}`);
  }
  const books = ids.map((id) => file(`library/${id}.pdf`, id, id));
  const tints = cardTints(books);
  expect(new Set(tints).size).toBe(4);
  // Reading another book reorders the cells; each keeps its colour.
  const reordered = [books[2], books[0], books[3], books[1]];
  expect(cardTints(reordered)).toEqual([tints[2], tints[0], tints[3], tints[1]]);
  // On its own a book wears its own tint.
  expect(cardTints([books[3]])).toEqual([target]);
});

test("a full-height cell clamps the title to five lines and a half-height cell to four", () => {
  const topic = (n: number) => ({
    id: "t",
    name: "t",
    createdAt: 0,
    files: Array.from({ length: n }, (_, i) => file(`library/${i}.pdf`)),
  });
  const lines = (n: number) => coverTiles(topic(n)).map((t) => coverTitleLines(t, n));
  expect(lines(1)).toEqual([5]);
  expect(lines(2)).toEqual([5, 5]);
  expect(lines(3)).toEqual([5, 4, 4]);
  expect(lines(4)).toEqual([4, 4, 4, 4]);
});

test("a Latin cover title is marked English so it can hyphenate; a CJK one is left to the page", () => {
  expect(coverTitleLang("Frankenstein")).toBe("en");
  expect(coverTitleLang("A New Theory about Light and Colors")).toBe("en");
  expect(coverTitleLang("光的波动说：从惠更斯到菲涅耳")).toBeUndefined();
  expect(coverTitleLang("Notes：光学")).toBeUndefined();
});

test("a cover title's size is capped by its longest Latin word, and only a long one", () => {
  expect(coverTitleFitCqi("Frankenstein")).toBe(12.9);
  expect(coverTitleFitCqi("The Odyssey")).toBeUndefined();
  expect(coverTitleFitCqi("Pride and Prejudice")).toBe(17.2);
  expect(coverTitleFitCqi("光的波动说：从惠更斯到菲涅耳")).toBeUndefined();
});

test("a card sets all its titles at the smallest cap among them", () => {
  expect(cardTitleFitCqi(["Frankenstein", "Pride and Prejudice", "Moby-Dick"])).toBe(12.9);
  expect(cardTitleFitCqi(["The Odyssey", "光学"])).toBeUndefined();
});
