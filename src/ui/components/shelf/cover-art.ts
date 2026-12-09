// Which of the six cover bindings a book is bound in, derived from its name, so
// a book wears the same tone on every screen and every launch. CoverBand reads
// it for the spine and the placeholder tone.

import { displayFileTitle } from "./file-title";

export type CoverBinding = 1 | 2 | 3 | 4 | 5 | 6;

// FNV-1a, 32-bit: stable across runs and engines, and spreads short strings.
export function coverHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// The display title with what a file name has and a cover would not: underscores
// for spaces, runs of spaces.
function cleanTitle(name: string): string {
  return displayFileTitle(name).replace(/_+/g, " ").replace(/\s{2,}/g, " ").trim();
}

// The key the look is derived from: the cleaned title, so "x.pdf" and the same
// book as "x.epub" or "x (z-lib.org).pdf" look the same.
function coverKey(name: string): string {
  return cleanTitle(name).toLowerCase();
}

export function coverBinding(name: string): CoverBinding {
  return ((coverHash(coverKey(name)) % 6) + 1) as CoverBinding;
}

// The flat surface of each binding, for a host that wants the tone without the
// artwork. Literal, because Tailwind finds classes by scanning source text.
const BINDING_TONE: Record<CoverBinding, string> = {
  1: "bg-(--cover-1-bg) text-(--cover-1-ink)",
  2: "bg-(--cover-2-bg) text-(--cover-2-ink)",
  3: "bg-(--cover-3-bg) text-(--cover-3-ink)",
  4: "bg-(--cover-4-bg) text-(--cover-4-ink)",
  5: "bg-(--cover-5-bg) text-(--cover-5-ink)",
  6: "bg-(--cover-6-bg) text-(--cover-6-ink)",
};

export function bindingToneClass(binding: CoverBinding): string {
  return BINDING_TONE[binding];
}
