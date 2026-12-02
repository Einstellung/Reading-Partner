// The EPUB readers' blocks for ViewInstance.topPassage: every top-level block
// of a mounted spine document with its line boxes, read off the reader's own
// tree. The sheet's tree holds the whole spine document laid out in columns
// and shows one of them, so a line is only on the sheet when it falls inside
// the box the sheet shows its text through; querying the page's DOM from
// outside cannot tell those apart (docs/pitfall/732). Which block wins is
// reading/engine/top-passage.ts.

import type { ScreenPassage } from "../../platform/app/reader-contract";
import { caretAtPoint } from "./caret";
import { epubCfi, pointSteps } from "./file/cfi";
import { textRectsOf } from "./mark-draw";
import { mergeLines, pickTopPassage, type Box, type LineBox, type PassageBlock } from "../engine/top-passage";

const BLOCKS = "p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, figcaption";

export interface TreeBlock extends PassageBlock {
  el: Element;
}

function onSheet(line: Box, sheet: Box | null): LineBox {
  if (!sheet) return { ...line, onSheet: true };
  const left = Math.max(line.left, sheet.left);
  const right = Math.min(line.right, sheet.right);
  const top = Math.max(line.top, sheet.top);
  const bottom = Math.min(line.bottom, sheet.bottom);
  const across = right - left > (line.right - line.left) / 2;
  const down = bottom - top >= (line.bottom - line.top) / 2;
  return across && down ? { left, top, right, bottom, onSheet: true } : { ...line, onSheet: false };
}

/**
 * Every top-level block under `root` in document order, with its lines in
 * window coordinates. `sheet` is the box, in window coordinates, the tree
 * shows through (a page card's text block, the phone screen's column); a line
 * outside it is in a column the sheet clips away. Null: all of it shows.
 *
 * The lines are joined before they are measured against the sheet, so two
 * clones of one document report the same lines in the same order whichever
 * column each is showing.
 */
export function treeBlocks(root: Element, sheet: Box | null): TreeBlock[] {
  const owner = root.ownerDocument;
  const range = owner.createRange();
  const out: TreeBlock[] = [];
  for (const el of Array.from(root.querySelectorAll(BLOCKS))) {
    // A block inside another counted block (a <p> in a <blockquote>) is read
    // as part of it.
    if (el.parentElement?.closest(BLOCKS)) continue;
    range.selectNodeContents(el);
    const raw = textRectsOf(range).map((r) => ({
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      onSheet: true,
    }));
    const lines = mergeLines(raw).map((l) => onSheet(l, sheet));
    if (lines.length === 0) continue;
    out.push({ el, text: el.textContent ?? "", lines });
  }
  return out;
}

/** A spine document mounted in a shadow host, as the phone's two views keep one. */
export interface MountedTree {
  spine: number;
  idref: string;
  shadow: ShadowRoot;
  root: Element;
}

/**
 * The phone's topPassage over the documents it has on screen, in order. The
 * page is the pagination table's for the character at the start of the
 * passage's first line on screen (`pageOf` maps a CFI to it), or `fallback`
 * when that cannot be read.
 */
export function passageInTrees(
  trees: readonly MountedTree[],
  sheet: Box | null,
  view: Box,
  pageOf: (cfi: string) => number | null,
  fallback: number,
): ScreenPassage | null {
  const blocks = trees.flatMap((tree) => treeBlocks(tree.root, sheet).map((b) => ({ ...b, tree })));
  const picked = pickTopPassage(blocks, view);
  if (!picked) return null;
  const line = picked.block.lines[picked.firstShown];
  const { tree } = picked.block;
  const caret = caretAtPoint(tree.shadow, tree.root, line.left + 2, (line.top + line.bottom) / 2);
  const local = caret ? pointSteps(caret.node, caret.offset) : null;
  const page = local ? pageOf(epubCfi(tree.spine, tree.idref, local)) : null;
  const r = picked.rect;
  return {
    text: picked.block.text,
    pageIndex: page ?? fallback,
    rect: { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top },
  };
}
