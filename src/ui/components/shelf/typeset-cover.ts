// The cover a book without a cover image gets: set in type on a soft tint, like
// a plain cloth binding (docs/51, 2026-12 plan A). Every PDF gets one, because a
// PDF has no cover image and a shrunk raster of page one is a white sheet of
// unreadable text; an EPUB gets one when its package names no cover.
//
// What is decided here: which books are set in type without asking for an
// image, which tint a book wears, and where the title sits in a cell. How it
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

// Where the title sits. A cell as tall as the whole cover reads as a book: the
// rule near the top and the title at the foot. A half-height cell is too short
// for that gap, so the title follows the rule at the top.
export type CoverTitlePlace = "foot" | "head";

export function coverTitlePlace(tile: Pick<CoverTile, "rowSpan">, tileCount: number): CoverTitlePlace {
  const rows = tileCount >= 3 ? 2 : 1;
  return tile.rowSpan >= rows ? "foot" : "head";
}
