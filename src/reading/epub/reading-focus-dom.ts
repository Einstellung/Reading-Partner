// A paginated spine is one tree holding multiple screenfuls. Read its text
// runs in layout coordinates so a clipped column contributes only its words.
import { intersectBoxes } from "../engine/reading-focus";
import type { Box } from "../engine/top-passage";

const BLOCK = "p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, figcaption, td, th, math";
const EXCLUDED = "script, style, noscript, input, textarea, select, button, [contenteditable], [hidden], [aria-hidden='true']";
const MAX_EXCERPTS = 12;

function clips(overflow: string): boolean {
  return overflow !== "" && overflow !== "visible";
}

function contains(view: Box, rect: Box): boolean {
  const edge = 0.5;
  return rect.left >= view.left - edge && rect.right <= view.right + edge &&
    rect.top >= view.top - edge && rect.bottom <= view.bottom + edge;
}

function visibleRun(range: Range, node: Text, view: Box, start: number, end: number): string {
  range.setStart(node, start);
  range.setEnd(node, end);
  const boxes = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
  if (boxes.length === 0 || !boxes.some((rect) => intersectBoxes(rect, view))) return "";
  if (boxes.every((rect) => contains(view, rect))) return node.data.slice(start, end);
  if (end - start <= 1) return "";
  let middle = Math.floor((start + end) / 2);
  // Keep both halves of a surrogate pair together.
  const code = node.data.charCodeAt(middle);
  if (code >= 0xdc00 && code <= 0xdfff) middle++;
  if (middle >= end) return "";
  return visibleRun(range, node, view, start, middle) + visibleRun(range, node, view, middle, end);
}

export function visibleBookExcerpts(root: Element, view: Box): string[] {
  const body = root.querySelector("body");
  const owner = root.ownerDocument;
  const win = owner.defaultView;
  if (!body || !win || !root.isConnected) return [];
  const computedStyle = win.getComputedStyle.bind(win);
  const rects = new Map<Element, Box | null>();

  function clipOf(el: Element): Box | null {
    if (rects.has(el)) return rects.get(el) ?? null;
    const inherited = el === root || !el.parentElement ? view : clipOf(el.parentElement);
    const style = computedStyle(el);
    let result = inherited;
    if (!inherited || el.matches(EXCLUDED) || style.visibility !== "visible" ||
        style.display === "none" || style.contentVisibility === "hidden" || Number(style.opacity || 1) === 0) {
      result = null;
    } else if (el !== root && (clips(style.overflowX) || clips(style.overflowY))) {
      const box = el.getBoundingClientRect();
      result = intersectBoxes(inherited, {
        left: clips(style.overflowX) ? box.left : inherited.left,
        right: clips(style.overflowX) ? box.right : inherited.right,
        top: clips(style.overflowY) ? box.top : inherited.top,
        bottom: clips(style.overflowY) ? box.bottom : inherited.bottom,
      });
    }
    rects.set(el, result);
    return result;
  }

  const walker = owner.createTreeWalker(body, win.NodeFilter.SHOW_TEXT);
  const range = owner.createRange();
  const excerpts: string[] = [];
  let block: Element | null = null;
  let text = "";
  const flush = () => {
    if (text.trim()) excerpts.push(text.trim());
    text = "";
  };
  while (excerpts.length < MAX_EXCERPTS) {
    const node = walker.nextNode() as Text | null;
    if (!node) break;
    const el = node.parentElement;
    if (!el || !node.data) continue;
    const clip = clipOf(el);
    if (!clip) continue;
    const shown = visibleRun(range, node, clip, 0, node.length);
    if (!shown) continue;
    const nextBlock = el.closest(BLOCK) ?? el;
    if (nextBlock !== block) {
      flush();
      block = nextBlock;
    }
    // Stay in reading order. Keep short standalone math and headings alongside
    // the longer paragraphs whose prefixes fill the text budget.
    if (text.length < 280) text += shown.slice(0, 280 - text.length);
  }
  flush();
  return excerpts.slice(0, MAX_EXCERPTS);
}
