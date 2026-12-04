import { expect, test } from "bun:test";
import type { FileRef } from "../../../../src/platform/app/topics";
import {
  asksForCoverImage,
  cardTints,
  COVER_TINTS,
  coverTint,
  coverTitlePlace,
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

test("a full-height cell puts the title at the foot, a half cell at the head", () => {
  const topic = (n: number) => ({
    id: "t",
    name: "t",
    createdAt: 0,
    files: Array.from({ length: n }, (_, i) => file(`library/${i}.pdf`)),
  });
  const places = (n: number) => coverTiles(topic(n)).map((t) => coverTitlePlace(t, n));
  expect(places(1)).toEqual(["foot"]);
  expect(places(2)).toEqual(["foot", "foot"]);
  expect(places(3)).toEqual(["foot", "head", "head"]);
  expect(places(4)).toEqual(["head", "head", "head", "head"]);
});
