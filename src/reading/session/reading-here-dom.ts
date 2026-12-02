// The DOM half of "reading here" (reading-here.ts): the paragraph at the top of
// what the reader has on screen, and where on screen it is, for the flight into
// the lesson.
//
// Both EPUB readers draw a section into a same-origin iframe, so the blocks are
// read off its document and their boxes moved into the window's coordinates by
// the frame's own. The PDF engine paints its text, so a PDF has no blocks here:
// the caller falls back to the page's extracted text (pageTextPassage), and
// the flight starts from the top of the reading pane.

import { foldSpace, pickTopBlock, type PassageBlock } from "./reading-here";

const BLOCKS = "p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, figcaption";

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CapturedPassage {
  text: string;
  // Where the block is on screen, clipped to the view, in window coordinates.
  rect: Rect;
}

interface Located extends PassageBlock {
  rect: Rect;
}

function visibleFrames(root: ParentNode): HTMLIFrameElement[] {
  return [...root.querySelectorAll("iframe")].filter((f) => {
    const r = f.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
  });
}

function framedBlocks(frame: HTMLIFrameElement, clip: Rect): Located[] {
  let doc: Document | null = null;
  try {
    doc = frame.contentDocument;
  } catch {
    return []; // a cross-origin frame is not a page of the book
  }
  if (!doc) return [];
  const origin = frame.getBoundingClientRect();
  return blocksIn(doc, origin, clip);
}

function shadowRootsUnder(root: ParentNode): ShadowRoot[] {
  const out: ShadowRoot[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    if (!el.shadowRoot) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight) continue;
    out.push(el.shadowRoot, ...shadowRootsUnder(el.shadowRoot));
  }
  return out;
}

function blocksIn(doc: ParentNode, origin: { left: number; top: number }, clip: Rect): Located[] {
  const out: Located[] = [];
  for (const el of doc.querySelectorAll<HTMLElement>(BLOCKS)) {
    // A block nested in another counted block (a <p> in a <blockquote>) is read
    // as part of it.
    if (el.parentElement?.closest(BLOCKS)) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const left = origin.left + r.left;
    const top = origin.top + r.top;
    // Off to the side: a paged reader lays the neighbouring pages out in
    // columns beside the one on screen.
    if (left + r.width <= clip.left || left >= clip.left + clip.width) continue;
    out.push({
      text: el.textContent ?? "",
      top,
      bottom: top + r.height,
      rect: { left, top, width: r.width, height: r.height },
    });
  }
  return out;
}

function clipRect(r: Rect, to: Rect): Rect {
  const left = Math.max(r.left, to.left);
  const top = Math.max(r.top, to.top);
  const right = Math.min(r.left + r.width, to.left + to.width);
  const bottom = Math.min(r.top + r.height, to.top + to.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * The paragraph at the top of the page on screen under `root`, or null when
 * the page has no text in the DOM. `topInset` is what covers the top of the
 * view (a top bar over the page).
 */
export function capturePassage(root: ParentNode = document, topInset = 0): CapturedPassage | null {
  const view: Rect = { left: 0, top: topInset, width: window.innerWidth, height: window.innerHeight - topInset };
  // The paged EPUB reader draws each page card into an open shadow root, whose
  // boxes are already in the window's coordinates.
  const shadowBlocks = shadowRootsUnder(root).flatMap((shadow) => blocksIn(shadow, { left: 0, top: 0 }, view));
  const fromShadow = pickTopBlock(shadowBlocks, view.top, view.top + view.height) as Located | null;
  if (fromShadow) return { text: foldSpace(fromShadow.text), rect: clipRect(fromShadow.rect, view) };
  for (const frame of visibleFrames(root)) {
    const fr = frame.getBoundingClientRect();
    const clip = clipRect({ left: fr.left, top: fr.top, width: fr.width, height: fr.height }, view);
    if (clip.width === 0 || clip.height === 0) continue;
    const blocks = framedBlocks(frame, clip);
    const top = pickTopBlock(blocks, clip.top, clip.top + clip.height) as Located | null;
    if (!top) continue;
    return { text: foldSpace(top.text), rect: clipRect(top.rect, clip) };
  }
  return null;
}

/** Where a passage with no box of its own starts its flight: the top band of the pane. */
export function paneTopRect(pane: Element | null, topInset = 0): Rect {
  const r = pane?.getBoundingClientRect();
  const left = r ? r.left : 0;
  const width = r ? r.width : window.innerWidth;
  const top = (r ? r.top : 0) + topInset + 24;
  return { left: left + width * 0.15, top, width: width * 0.7, height: 96 };
}
