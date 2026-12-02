// Which paragraph on screen is the one being read: the engine-neutral half of
// ViewInstance.topPassage (platform/app/reader-contract.ts). Every reader hands
// in its blocks in reading order, each with its line boxes in window
// coordinates, and gets back the block and the box it shows on screen. The
// EPUB sheets and the phone's column read the lines off their own trees
// (reading/epub/top-passage-dom.ts), the PDF off PDFium's text geometry
// (pdf-passage.ts). Nothing here touches the DOM.
//
// The rule. A line is on screen when it is on the sheet (not in a neighbouring
// column the sheet clips away) and at least half of its height is inside the
// view. A block is a candidate when its first line is on screen — its top edge
// is in the view — or when the lines it has on screen add up to more than half
// of its height, counting every line it has wherever it is laid out. So the
// last lines of a paragraph that began on the page before are passed over
// unless they are most of it, and a paragraph scrolled most of the way up
// under the top bar is still the one being read while most of it shows. Of the
// candidates, the first in reading order that is long enough to be prose wins;
// when none is, the first of any length.

/** Shorter than this, a block is a heading, a dateline or a running head. */
export const MIN_PASSAGE_CHARS = 40;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One line of a block. `onSheet` false: laid out where the sheet does not show it. */
export interface LineBox extends Box {
  onSheet: boolean;
}

export interface PassageBlock {
  text: string;
  /** Every line, in reading order, in window coordinates. */
  lines: readonly LineBox[];
}

export interface PickedPassage<T extends PassageBlock> {
  block: T;
  /** The union of the block's lines on screen, cut to the view. */
  rect: Box;
  /** Index of the block's first line on screen. */
  firstShown: number;
}

function overlapY(line: Box, view: Box): number {
  return Math.min(line.bottom, view.bottom) - Math.max(line.top, view.top);
}

/** On the sheet, across the view, and at least half its height inside it. */
export function lineOnScreen(line: LineBox, view: Box): boolean {
  if (!line.onSheet) return false;
  const height = line.bottom - line.top;
  if (height <= 0) return false;
  if (line.right <= view.left || line.left >= view.right) return false;
  return overlapY(line, view) >= height / 2;
}

/**
 * Line boxes as the layout reports them, one per text run, joined into lines:
 * consecutive boxes that share most of their height are one line (an italic
 * word in a sentence is a second box on the same line). Only neighbours are
 * joined, so the last line of one column never merges with the first of the
 * next, which sits at a different height anyway.
 */
export function mergeLines(boxes: readonly LineBox[]): LineBox[] {
  const out: LineBox[] = [];
  for (const b of boxes) {
    if (b.bottom - b.top <= 0 || b.right - b.left <= 0) continue;
    const last = out[out.length - 1];
    if (last && last.onSheet === b.onSheet) {
      const shared = Math.min(last.bottom, b.bottom) - Math.max(last.top, b.top);
      const smaller = Math.min(last.bottom - last.top, b.bottom - b.top);
      if (shared > smaller / 2) {
        out[out.length - 1] = {
          left: Math.min(last.left, b.left),
          top: Math.min(last.top, b.top),
          right: Math.max(last.right, b.right),
          bottom: Math.max(last.bottom, b.bottom),
          onSheet: last.onSheet,
        };
        continue;
      }
    }
    out.push({ ...b });
  }
  return out;
}

/** Whether a block is a candidate under the rule at the head of the file. */
export function blockShown(lines: readonly LineBox[], view: Box): boolean {
  if (lines.length === 0) return false;
  if (lineOnScreen(lines[0], view)) return true;
  let total = 0;
  let shown = 0;
  for (const line of lines) {
    const h = line.bottom - line.top;
    total += h;
    if (lineOnScreen(line, view)) shown += Math.min(h, overlapY(line, view));
  }
  return total > 0 && shown > total / 2;
}

function shownRect(lines: readonly LineBox[], view: Box): { rect: Box; firstShown: number } | null {
  let rect: Box | null = null;
  let firstShown = -1;
  lines.forEach((line, i) => {
    if (!lineOnScreen(line, view)) return;
    if (firstShown < 0) firstShown = i;
    const cut = {
      left: Math.max(line.left, view.left),
      top: Math.max(line.top, view.top),
      right: Math.min(line.right, view.right),
      bottom: Math.min(line.bottom, view.bottom),
    };
    rect = rect
      ? {
          left: Math.min(rect.left, cut.left),
          top: Math.min(rect.top, cut.top),
          right: Math.max(rect.right, cut.right),
          bottom: Math.max(rect.bottom, cut.bottom),
        }
      : cut;
  });
  return rect && firstShown >= 0 ? { rect, firstShown } : null;
}

function fold(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The block being read, under the rule at the head of the file, or null when no text is on screen. */
export function pickTopPassage<T extends PassageBlock>(
  blocks: readonly T[],
  view: Box,
  minChars = MIN_PASSAGE_CHARS,
): PickedPassage<T> | null {
  let fallback: PickedPassage<T> | null = null;
  for (const block of blocks) {
    const text = fold(block.text);
    if (!text || !blockShown(block.lines, view)) continue;
    const shown = shownRect(block.lines, view);
    if (!shown) continue;
    const picked = { block, ...shown };
    if (text.length >= minChars) return picked;
    fallback ??= picked;
  }
  return fallback;
}
