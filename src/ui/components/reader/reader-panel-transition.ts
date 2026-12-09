// Opening and shutting the reader's side panel as one motion (docs/ui/1030).
//
// As a column (lg and up) the panel takes its width out of the page, and the
// engine answers that with a re-fit: the zoom plugin waits 150ms after the
// resize and then re-lays every page out (docs/pitfall/embedpdf/57). That
// re-fit must not be seen, and the bar floating over the page must stay drawn
// and live the whole time. So the layout changes in one step, and the motion
// is carried by transforms:
//
// - the book: a copy of the page area as it was (a ghost: the same page
//   images, already decoded) stands over the live one and is carried to the
//   new box — scaled by the ratio of the widths when the page is fitted to its
//   width, since that is what the re-fit will arrive at — while the engine
//   re-fits underneath, out of sight. Once the motion is over and the live
//   page has stopped changing, the ghost fades off it;
// - the panel: slides in from (or, as a copy, out to) the left edge on the
//   same curve, so its edge and the book's stay together;
// - the bar's capsules: each slides from where it stood to where the narrower
//   or wider bar puts it. The bar is never copied, never hidden and never
//   cross-faded.
//
// An EPUB's pages are shadow roots, which a copy does not carry. There the
// live page area reflows to its new width in the step that changes the layout,
// before anything moves, and then slides from its old left edge.
//
// Page images are copied as canvases: the engine revokes each image's blob:
// URL once it has loaded, so a copied <img> would draw broken.
//
// As a drawer (below lg) the panel slides over the page by transform already
// and the page never moves, so the toggle runs plain.
import { flushSync } from "react-dom";

import {
  animateTransform,
  canAnimate,
  flipMove,
  ghostMotion,
  motionTiming,
  rect,
  reducesMotion,
  settled,
  whenSteady,
  type Box,
} from "../base/flip";

// The width at which the panel is a column: Tailwind's `lg`, the same number as
// sidebar/sidebar-column.ts COLUMN_MEDIA_QUERY (a test holds the two equal).
// Spelled here rather than imported because the sidebar directory already
// depends on this one, and the import back would make the two a cycle.
export const PANEL_COLUMN_QUERY = "(min-width: 1024px)";


// Where the pieces are found. The panel and the frame are App's; the capsules
// are the reader bar's (ReaderTopBar.tsx).
export const PANEL_SELECTOR = "[data-reader-panel]";
export const FRAME_SELECTOR = "[data-book-frame]";
export const CHROME_FLIP_SELECTOR = "[data-reader-chrome=top] [data-chrome-flip]";
// A page area whose content a copy cannot carry (EpubReaderPane's root).
const SHADOW_PAGES_SELECTOR = "[data-testid=epub-reader]";

// The column's width (sidebar/Sidebar.tsx PANEL_WIDTH_CLASS, `lg:w-[280px]`),
// to know how far down a shrinking copy has to reach before it is measured.
const PANEL_COLUMN_PX = 280;

// Between the ghosts and the bar: over the page and the panel's column, under
// the bar (readerChromeClass's z-10) and everything stacked above it.
const GHOST_Z = "5";
const PANEL_Z = "6";

// How long the page has to stay unchanged before the ghost may leave it, and
// the most the ghost waits for that after the motion.
const QUIET_MS = 120;
const MAX_WAIT_MS = 700;
const FADE_MS = 160;

export interface PanelMotionOptions {
  // The page is fitted to its column's width (the vertical layout), so it
  // scales with the column; false keeps its size (the paged strip, fitted to
  // its height).
  scales?: boolean;
}

let running: (() => void) | null = null;

export function toggleReaderPanel(
  toggle: () => void,
  win: Window | null = globalThis.window ?? null,
  options: PanelMotionOptions = {},
): void {
  if (!win?.matchMedia?.(PANEL_COLUMN_QUERY).matches) {
    toggle();
    return;
  }
  // A motion still running ends where it was going before the next one starts.
  running?.();
  const doc = win.document;
  const panel = doc.querySelector<HTMLElement>(PANEL_SELECTOR);
  const frame = doc.querySelector<HTMLElement>(FRAME_SELECTOR);
  const stage = frame?.closest("main") as HTMLElement | null | undefined;
  if (reducesMotion(win) || !panel || !frame || !stage || !canAnimate(frame)) {
    flushSync(toggle);
    return;
  }
  movePanel(doc, panel, frame, stage, toggle, options.scales !== false);
}

function movePanel(
  doc: Document,
  panel: HTMLElement,
  frame: HTMLElement,
  stage: HTMLElement,
  toggle: () => void,
  scales: boolean,
): void {
  const timing = motionTiming("--duration-spring", "--spring-soft-curve", doc);
  const opening = panel.getAttribute("aria-hidden") === "true";
  const stageBox = rect(stage);
  const frameBefore = rect(frame);
  const panelBefore = rect(panel);
  const live = !!frame.querySelector(SHADOW_PAGES_SELECTOR);

  const layer = doc.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  Object.assign(layer.style, {
    position: "absolute",
    inset: "0",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: GHOST_Z,
    contain: "strict",
  });

  // The panel leaving: the column is gone from the layout the moment the state
  // changes, so a copy of it slides out.
  let panelGhost: HTMLElement | null = null;
  if (!opening) {
    panelGhost = ghostOf(panel, panelBefore, stageBox);
    panelGhost.style.zIndex = "1";
    layer.append(panelGhost);
  }

  let bookGhost: HTMLElement | null = null;
  if (!live) {
    // Reaches further down than the frame when it will shrink: by the inverse
    // of the ratio of the widths (ghostMotion).
    const reach = opening ? (frameBefore.height * frameBefore.width) / Math.max(1, frameBefore.width - PANEL_COLUMN_PX) : frameBefore.height;
    bookGhost = ghostOf(frame, frameBefore, stageBox, reach);
    layer.prepend(bookGhost);
  }
  stage.append(layer);
  if (bookGhost) copyScroll(frame, bookGhost);

  const animations: Animation[] = [];
  const panelStyle = { position: panel.style.position, zIndex: panel.style.zIndex };
  const frameStyle = { visibility: frame.style.visibility, boxShadow: frame.style.boxShadow };
  let done = false;
  let committed = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (running === finish) running = null;
    if (!committed) flushSync(toggle);
    for (const a of animations) a.cancel();
    layer.remove();
    panel.style.position = panelStyle.position;
    panel.style.zIndex = panelStyle.zIndex;
    frame.style.visibility = frameStyle.visibility;
    frame.style.boxShadow = frameStyle.boxShadow;
  };
  running = finish;

  // The state changes now; every motion is created at its first keyframe and
  // held there until the frames this step costs (the copy's images going to
  // the GPU, an EPUB's reflow, the panel's first raster) are over.
  const chrome = [...doc.querySelectorAll<HTMLElement>(CHROME_FLIP_SELECTOR)];
  const moved = flipMove(chrome, () => flushSync(toggle), timing, true);
  committed = true;
  animations.push(...moved.animations);
  const frameAfter = rect(frame);
  const hold = (a: Animation | null) => {
    if (!a) return;
    a.pause();
    animations.push(a);
  };

  // Over the ghosts while it moves, so the edge the two share stays clean.
  if (opening) {
    panel.style.position = "relative";
    panel.style.zIndex = PANEL_Z;
    hold(animateTransform(panel, [{ transform: "translateX(-100%)" }, { transform: "none" }], timing));
  } else if (panelGhost) {
    hold(animateTransform(panelGhost, [{ transform: "none" }, { transform: "translateX(-100%)" }], timing));
  }

  if (bookGhost) {
    // The live page re-fits out of sight: hidden, it is laid out and the
    // engine renders, but nothing of it is rastered while the copy moves.
    frame.style.visibility = "hidden";
    const m = ghostMotion(frameBefore, frameAfter, scales);
    bookGhost.style.height = `${m.height}px`;
    hold(
      animateTransform(
        bookGhost,
        [{ transform: "none" }, { transform: `translate(${m.dx}px, ${m.dy}px) scale(${m.scale})` }],
        timing,
      ),
    );
  } else {
    // The live page area, already reflowed to its new width, slides from its
    // old left edge. Narrower than the box it starts in, it trails a strip of
    // its own ground (a shadow: painted, not laid out) over the gap.
    const dx = frameBefore.left - frameAfter.left;
    const gap = frameBefore.left + frameBefore.width - (frameAfter.left + frameAfter.width) - dx;
    if (gap > 0) frame.style.boxShadow = `${gap}px 0 0 0 ${groundOf(frame)}`;
    hold(animateTransform(frame, [{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing));
  }

  whenSteady(doc.defaultView ?? window, () => {
    if (done) return;
    for (const a of animations) a.play();
    void settled(animations).then(async () => {
      if (done) return;
      if (bookGhost) {
        // The page comes back under the copy, is drawn, and once it has
        // stopped changing the copy fades off it.
        frame.style.visibility = frameStyle.visibility;
        await quiet(frame, QUIET_MS, MAX_WAIT_MS);
        if (done) return;
        const fade = bookGhost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "linear", fill: "both" });
        await fade.finished.catch(() => {});
      }
      finish();
    });
  });
}

// A copy of `el` as it stands, placed over it in the stage's coordinates.
// It is made in a document with no window, where an image never loads, and
// brought into the page once its images are canvases: a copied image would
// otherwise fetch its revoked URL and log a failed load.
function ghostOf(el: HTMLElement, box: Box, stageBox: Box, reach = box.height): HTMLElement {
  const doc = el.ownerDocument;
  const copy = doc.implementation.createHTMLDocument("").importNode(el, true) as HTMLElement;
  copy.removeAttribute("id");
  copy.removeAttribute("data-book-frame");
  copy.removeAttribute("data-reader-panel");
  for (const named of copy.querySelectorAll("[id]")) named.removeAttribute("id");
  paintImages(el, copy, { ...box, height: reach });
  const ghost = doc.adoptNode(copy);
  Object.assign(ghost.style, {
    position: "absolute",
    left: `${box.left - stageBox.left}px`,
    top: `${box.top - stageBox.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    margin: "0",
    transformOrigin: "0 0",
    willChange: "transform",
    visibility: "visible",
  });
  return ghost;
}

// The colour the page area is drawn on: the frame's own (the page), else the
// first box in it that has one.
function groundOf(frame: HTMLElement): string {
  const view = frame.ownerDocument.defaultView;
  for (const el of [frame, frame.firstElementChild]) {
    if (!el || !view) continue;
    const bg = view.getComputedStyle(el).backgroundColor;
    if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") return bg;
  }
  return "transparent";
}

// The engine hands each page image a blob: URL and revokes it once the image
// has loaded, so a copied <img> has nothing to load and draws as a broken
// image. Each one is swapped for a canvas holding the pixels the original
// already decoded.
// Only the images inside `seen` are drawn: the rest are never on screen while
// the copy stands, and drawing one makes the engine decode it on the spot.
function paintImages(from: Element, to: Element, seen: Box): void {
  const originals = from.querySelectorAll("img");
  const copies = to.querySelectorAll("img");
  originals.forEach((img, i) => {
    const copy = copies[i];
    if (!copy) return;
    const canvas = from.ownerDocument.createElement("canvas");
    canvas.className = copy.className;
    canvas.style.cssText = copy.style.cssText;
    const box = img.getBoundingClientRect();
    const visible =
      box.right > seen.left && box.left < seen.left + seen.width && box.bottom > seen.top && box.top < seen.top + seen.height;
    if (visible && img.complete && img.naturalWidth > 0) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      try {
        canvas.getContext("2d")?.drawImage(img, 0, 0);
      } catch {
        // A tainted or undrawable image leaves its place blank.
      }
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    // The box the image was laid out in, whatever sized it.
    if (!canvas.style.width) canvas.style.width = `${img.offsetWidth || box.width}px`;
    if (!canvas.style.height) canvas.style.height = `${img.offsetHeight || box.height}px`;
    copy.replaceWith(canvas);
  });
}

// A copy starts scrolled to the top: give each scrolled box its offset back.
function copyScroll(from: Element, to: Element): void {
  const a = from.ownerDocument.createTreeWalker(from, NodeFilter.SHOW_ELEMENT);
  const b = to.ownerDocument.createTreeWalker(to, NodeFilter.SHOW_ELEMENT);
  let x: Node | null = a.currentNode;
  let y: Node | null = b.currentNode;
  while (x && y) {
    const ex = x as Element;
    if (ex.scrollTop || ex.scrollLeft) {
      (y as Element).scrollTop = ex.scrollTop;
      (y as Element).scrollLeft = ex.scrollLeft;
    }
    x = a.nextNode();
    y = b.nextNode();
  }
}

// Resolves once `el`'s subtree has gone `ms` without a change, or after `max`.
function quiet(el: Element, ms: number, max: number): Promise<void> {
  return new Promise((resolve) => {
    let timer = setTimeout(done, ms);
    const cap = setTimeout(done, max);
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(done, ms);
    });
    observer.observe(el, { subtree: true, childList: true, attributes: true });
    function done() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(cap);
      resolve();
    }
  });
}
