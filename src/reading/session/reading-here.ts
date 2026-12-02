// "Reading here": the passage a reader brings into the book's lesson when they
// leave the page for it (Lumen pressed over a book, the top-bar book button,
// the phone's Learn). The passage is the paragraph at the top of what is on
// screen, and it lands in the conversation as the reader's own line — the
// passage's opening and its page — which the lesson then teaches from.
//
// The pure half lives here: which block on screen is the one being read, how
// a PDF page's text yields one, what the row shows, what the model is told,
// and whether a press brings a new passage at all. The DOM half is
// reading-here-dom.ts.

import type { ReadingHere } from "../../platform/app/threads";

export type { ReadingHere };

/** A block of text on screen, with its vertical extent in window coordinates. */
export interface PassageBlock {
  text: string;
  top: number;
  bottom: number;
}

// Shorter than this, a block is a heading, a dateline or a running head, not
// the paragraph being read: the first longer one under it is.
export const MIN_PASSAGE_CHARS = 40;
// How much of a block has to be on screen for it to be the one being read.
export const MIN_VISIBLE_PX = 36;
// What the model gets of a long paragraph. Enough for a stop's worth of
// teaching; the book's text is a tool call away for the rest.
export const PASSAGE_MAX = 900;
// What the row shows: the opening sentence or two.
export const OPENING_MAX = 180;

export function foldSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The block being read: the first in reading order whose bottom is below the
 * top of the view (with a few pixels' grace, so a paragraph whose last line has
 * scrolled almost out is not the one), and that is long enough to be prose.
 * When nothing on screen is long enough, the first visible block of any length.
 */
export function pickTopBlock(
  blocks: readonly PassageBlock[],
  viewTop: number,
  viewBottom: number,
  minChars = MIN_PASSAGE_CHARS,
): PassageBlock | null {
  // On screen by more than a sliver: a line and a half of it, or most of a
  // short block. The paragraph whose last line peeks out under the top bar has
  // been read; the one below it is being read.
  const shown = (b: PassageBlock) =>
    Math.min(b.bottom, viewBottom) - Math.max(b.top, viewTop) >= Math.min(MIN_VISIBLE_PX, (b.bottom - b.top) * 0.6);
  const visible = blocks.filter((b) => shown(b) && foldSpace(b.text) !== "");
  return visible.find((b) => foldSpace(b.text).length >= minChars) ?? visible[0] ?? null;
}

/**
 * A passage out of a page's plain text, for a reader whose page has no text in
 * the DOM (the PDF engine paints it). `fraction` is how far down the page the
 * top of the view is, 0 at the page's top: the paragraph that far into the
 * text stands in for the one at the top of the screen.
 */
export function pageTextPassage(pageText: string, fraction = 0): string | null {
  const paragraphs = pageText
    .split(/\n\s*\n|(?<=[.!?…。！？]["”’)]?)\s*\n/)
    .map(foldSpace)
    .filter((p) => p.length > 0);
  if (paragraphs.length === 0) return null;
  const total = paragraphs.reduce((n, p) => n + p.length, 0);
  const at = Math.max(0, Math.min(1, fraction)) * total;
  let seen = 0;
  let index = paragraphs.length - 1;
  for (let i = 0; i < paragraphs.length; i++) {
    seen += paragraphs[i].length;
    if (seen > at) {
      index = i;
      break;
    }
  }
  const long = paragraphs.slice(index).find((p) => p.length >= MIN_PASSAGE_CHARS);
  return capPassage(long ?? paragraphs[index]);
}

export function capPassage(text: string, max = PASSAGE_MAX): string {
  const folded = foldSpace(text);
  if (folded.length <= max) return folded;
  const cut = folded.slice(0, max);
  const stop = cut.lastIndexOf(" ");
  return `${(stop > max * 0.6 ? cut.slice(0, stop) : cut).trimEnd()}…`;
}

/** The opening sentence or two of a passage, for the row. */
export function passageOpening(text: string, max = OPENING_MAX): string {
  const folded = foldSpace(text);
  const sentences = folded.match(/[^.!?…。！？]+[.!?…。！？]+["”’)]*\s*/g) ?? [];
  let out = "";
  for (const s of sentences.slice(0, 2)) {
    if (out && (out + s).trim().length > max) break;
    out += s;
  }
  out = out.trim();
  if (!out) out = folded;
  return out.length <= max ? out : capPassage(out, max);
}

/** Where a passage is, as sameSpot compares it. */
export function readingHereKey(page: number | null, quote: string): string {
  return `${page ?? "-"}:${foldSpace(quote).slice(0, 64).toLowerCase()}`;
}

export function readingHere(args: {
  quote: string;
  page: number | null;
  label?: string | null;
  chapter?: string | null;
}): ReadingHere | null {
  const quote = capPassage(args.quote);
  if (!quote) return null;
  return {
    quote,
    page: args.page,
    label: args.label ?? (args.page === null ? null : String(args.page)),
    chapter: args.chapter?.trim() || null,
    key: readingHereKey(args.page, quote),
  };
}

/** The passage the latest "reading here" row in a conversation brought. */
export function latestReadingHere(
  messages: readonly { role: string; readingHere?: ReadingHere }[],
): ReadingHere | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const here = messages[i].readingHere;
    if (messages[i].role === "user" && here) return here;
  }
  return null;
}

/**
 * Whether a press brings this passage in. Not when the conversation's latest
 * passage is this one — a second press where nothing was read in between is
 * the lesson reopened, not a new stop. Nor when there is no passage to bring.
 */
export function bringsPassage(
  messages: readonly { role: string; readingHere?: ReadingHere }[],
  here: ReadingHere | null,
): boolean {
  if (!here) return false;
  return latestReadingHere(messages)?.key !== here.key;
}

/**
 * What the model is told the reader said: the passage as a Markdown quote,
 * then the line in the reader's words (UI copy, so it is in their language).
 * The row draws `readingHere` instead of this text.
 */
export function readingHereText(here: ReadingHere, line: string): string {
  return `> ${here.quote}\n\n${line.trim()}`;
}

/** The chapter the outline puts a 1-based page in: the last top-level-ish entry at or before it. */
export function chapterAtPage(
  outline: readonly { title: string; page: number; level: number }[],
  page: number | null,
): string | null {
  if (page === null) return null;
  let best: { title: string; page: number; level: number } | null = null;
  for (const item of outline) {
    if (item.page > page) continue;
    if (!best || item.page > best.page || (item.page === best.page && item.level <= best.level)) best = item;
  }
  return best ? foldSpace(best.title) || null : null;
}
