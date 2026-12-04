// The cover a book without a cover image gets: set in type on a soft tint, like
// a plain cloth binding (docs/51, 2026-12 plan A). Every PDF gets one, because a
// PDF has no cover image and a shrunk raster of page one is a white sheet of
// unreadable text; an EPUB gets one when its package names no cover.
//
// What is decided here: which books are set in type without asking for an
// image, which tint a book wears, and how many lines fit in a cell. How it
// looks is CoverBand.tsx; the tints are tokens in styles.css.

import { bookFormatOfPath } from "../../../platform/app/library";
import type { FileRef } from "../../../platform/app/topics";
import type { CoverTile } from "./topic-shelf";

// The tints, in the order the hash picks from. Each is a --cover-<name> ground
// and a --cover-<name>-ink for the title and the rule (styles.css).
export const COVER_TINTS = ["sage", "cream", "slate", "lilac", "forest"] as const;
export type CoverTint = (typeof COVER_TINTS)[number];

// Whether a book is worth asking for a cover image. A PDF never has one: the
// only picture in it is page one, which is what this cover replaces. A file
// whose name says neither format is asked, and the answer decides.
export function asksForCoverImage(file: FileRef): boolean {
  return bookFormatOfPath(file.path) !== "pdf";
}

// The tint a book is set in. Keyed by the book id where there is one, so a
// rename keeps the colour, and by the name for a file never opened. The same
// book always gets the same tint.
export function coverTint(file: Pick<FileRef, "name" | "hash">): CoverTint {
  return COVER_TINTS[hashIndex(tintKey(file), COVER_TINTS.length)];
}

// The tints of the books sharing one cover box, in the order given. Two cells
// of one tint side by side read as one block, so a book whose tint is taken
// steps to the next free one. Books claim in the order of their keys, not the
// order shown, so reading another book in a topic reorders its cells without
// recolouring them; a book on its own always wears its own tint.
export function cardTints(files: readonly Pick<FileRef, "name" | "hash">[]): CoverTint[] {
  const out: CoverTint[] = new Array(files.length);
  const taken = new Set<number>();
  const order = files.map((_, i) => i).sort((a, b) => (tintKey(files[a]) < tintKey(files[b]) ? -1 : 1));
  for (const i of order) {
    let index = hashIndex(tintKey(files[i]), COVER_TINTS.length);
    for (let step = 0; step < COVER_TINTS.length && taken.has(index); step++) {
      index = (index + 1) % COVER_TINTS.length;
    }
    taken.add(index);
    out[i] = COVER_TINTS[index];
  }
  return out;
}

function tintKey(file: Pick<FileRef, "name" | "hash">): string {
  return file.hash ?? file.name;
}

function hashIndex(key: string, n: number): number {
  // FNV-1a, then murmur3's finaliser so the low bits the modulo reads are
  // mixed: keys that differ in one letter ("Vol 1", "Vol 2") land apart.
  let h = 0x811c9dc5;
  for (const ch of key) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % n;
}

// The title follows the rule at the top of every shelf cell. Today's hero
// puts its cover title at the foot.
export type CoverTitlePlace = "foot" | "head";

export function coverTitleLines(tile: Pick<CoverTile, "rowSpan">, tileCount: number): 4 | 5 {
  const rows = tileCount >= 3 ? 2 : 1;
  return tile.rowSpan >= rows ? 5 : 4;
}

// The lang a cover title is set in. <html lang> is zh (it picks CJK glyphs), so
// a Latin title has to say it is English or the browser will not hyphenate it,
// and a long word in a narrow cell would be cut wherever it hits the edge.
export function coverTitleLang(title: string): "en" | undefined {
  return /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(title) ? undefined : "en";
}

// How large a cover title may be set, in cqi of its cell, so its longest Latin
// word fits on one line. Firefox will not hyphenate a capitalised word, and the
// rest of the clamp in CoverBand.tsx is sized for short words: a quarter cell on
// the phone is about 85px, where "Frankenstein" at the clamp's 12.7px broke as
// "Frankenste / in". About 80cqi of the cell is text and the serif's letters
// average about 0.5em (measured on that word), so the word fits below
// 155cqi / length. CJK breaks between any two characters and needs no cap;
// undefined means none.
export function coverTitleFitCqi(title: string): number | undefined {
  const longest = Math.max(0, ...(title.match(/[A-Za-z\u00c0-\u024f'’-]+/g) ?? []).map((w) => w.length));
  return longest > 8 ? Math.floor((155 / longest) * 10) / 10 : undefined;
}

// One size for every title on a card: the smallest cap any of them needs, so a
// long word does not leave its cell's title visibly smaller than its neighbours'.
export function cardTitleFitCqi(titles: string[]): number | undefined {
  const fits = titles.map(coverTitleFitCqi).filter((f): f is number => f !== undefined);
  return fits.length === 0 ? undefined : Math.min(...fits);
}
