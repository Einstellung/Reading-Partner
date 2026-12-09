// A book's first screen appears whole. Left to itself a reading pane paints in
// pieces as its engine gets there — the empty desk, then a mark's highlight bar,
// then the page raster or the text — and the reader watches the page assemble.
// So the frame around the pane holds its content at opacity 0 from the moment a
// book mounts until the first screen is painted, then shows it (styles.css,
// `data-first-screen`: "pending" holds the frame's children, "shown" plays a
// fade, and the attribute is gone once it has). A book opened from its cover
// claims the reveal instead (claimFirstScreen): the flying cover is over the
// frame then, so the content is let go at once and the cover lifts off it
// (book-flight/flight.ts).
//
// "Painted" is read off the DOM, not asked of an engine, because the two engines
// say "ready" at different points: PDFium's handle is ready before any page is
// rasterised (onInitialized fires at handleReady, the rasters land after
// layoutReady), foliate's after the text is laid out. So: the engine said
// ready, there is a page on screen — a PDF page raster (EmbedPdfView marks
// them `data-page-raster`) holding a loaded image, or an EPUB page card with
// its text in it — every raster on screen is loaded, nothing on screen is
// still held hidden for placement (docs/pitfall/embedpdf/63), every image on
// screen has loaded — including those inside the EPUB page cards' shadow
// roots — and the fonts are in. A timeout reveals whatever is there, so a
// book that never says ready (an engine error) is never left invisible.
import { useLayoutEffect, useRef } from "react";

export const FIRST_SCREEN_ATTRIBUTE = "data-first-screen";
export const PAGE_RASTER_ATTRIBUTE = "data-page-raster";

// Long enough for a large PDF's first raster on a slow device; past it the
// pane is shown as it stands.
export const FIRST_SCREEN_TIMEOUT_MS = 2000;
// The fade's length in styles.css (first-screen-in), plus a frame.
const FADE_MS = 240;

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface FirstScreenProbe {
  // The box an element occupies on screen.
  rectOf(el: Element): Box;
  // Whether the element is laid out but not drawn (visibility: hidden, which
  // is inherited, so the element's own computed value answers for its
  // ancestors too).
  hidden(el: Element): boolean;
}

// A page card with something laid out in it: a shadow root with elements.
function hasText(el: Element): boolean {
  const shadow = el.shadowRoot;
  return !!shadow && shadow.childElementCount > 0;
}

const domProbe: FirstScreenProbe = {
  rectOf: (el) => el.getBoundingClientRect(),
  hidden: (el) => el.ownerDocument.defaultView?.getComputedStyle(el).visibility === "hidden",
};

function meets(a: Box, b: Box): boolean {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
}

function loaded(img: HTMLImageElement): boolean {
  // A broken image is complete too: waiting on it would wait for the timeout.
  return img.complete;
}

// The images on screen inside `root`, light DOM and open shadow roots alike.
export function imagesOnScreen(root: Element, probe: FirstScreenProbe = domProbe): HTMLImageElement[] {
  const screen = probe.rectOf(root);
  const out: HTMLImageElement[] = [];
  // PDF pages never mount shadow-root content, so skip the full `*` tree walk.
  const hasRasters = root.querySelectorAll(`[${PAGE_RASTER_ATTRIBUTE}]`).length > 0;
  const visit = (scope: Element | ShadowRoot) => {
    for (const img of scope.querySelectorAll("img")) {
      if (meets(probe.rectOf(img), screen)) out.push(img);
    }
    if (hasRasters) return;
    for (const el of scope.querySelectorAll("*")) {
      const shadow = (el as Element).shadowRoot;
      if (shadow && meets(probe.rectOf(el), screen)) visit(shadow);
    }
  };
  visit(root);
  return out;
}

// Whether the first screen of the book in `root` is painted. `ready` is the
// engine's own word that it is up (onInitialized).
export function firstScreenPainted(root: Element, ready: boolean, probe: FirstScreenProbe = domProbe): boolean {
  if (!ready) return false;
  const screen = probe.rectOf(root);
  if (screen.right <= screen.left || screen.bottom <= screen.top) return false;
  // Something has to be on screen: a frame with no page in it yet is the
  // empty desk (or a mark's highlight bar on it), not the first screen.
  let pages = 0;
  for (const raster of root.querySelectorAll(`[${PAGE_RASTER_ATTRIBUTE}]`)) {
    if (!meets(probe.rectOf(raster), screen)) continue;
    if (probe.hidden(raster)) return false;
    const imgs = [...raster.querySelectorAll("img")];
    if (!imgs.some((img) => loaded(img) && img.naturalWidth > 0)) return false;
    pages++;
  }
  if (pages === 0) {
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot && meets(probe.rectOf(el), screen) && !probe.hidden(el) && hasText(el)) pages++;
    }
  }
  if (pages === 0) return false;
  if (!imagesOnScreen(root, probe).every(loaded)) return false;
  const fonts = root.ownerDocument?.fonts;
  return !fonts || fonts.status !== "loading";
}

// The next first screen's reveal, taken by a cover flying in over it
// (book-flight/flight.ts): the hold lets the content go at once, with no fade
// of its own, and resolves the claim. Released, the hold fades as usual.
export interface FirstScreenClaim {
  readonly painted: Promise<void>;
  release(): void;
}

let pendingClaim: { resolve: () => void } | null = null;

export function claimFirstScreen(): FirstScreenClaim {
  let resolve = () => {};
  const painted = new Promise<void>((r) => (resolve = r));
  const claim = { resolve };
  pendingClaim = claim;
  return {
    painted,
    release() {
      if (pendingClaim === claim) pendingClaim = null;
    },
  };
}

function takeClaim(): boolean {
  const claim = pendingClaim;
  if (!claim) return false;
  pendingClaim = null;
  claim.resolve();
  return true;
}

export interface RevealClock {
  frame(cb: () => void): unknown;
  cancelFrame(handle: unknown): void;
  later(cb: () => void, ms: number): unknown;
  cancelLater(handle: unknown): void;
  now(): number;
}

const browserClock: RevealClock = {
  frame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (h) => cancelAnimationFrame(h as number),
  later: (cb, ms) => setTimeout(cb, ms),
  cancelLater: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => performance.now(),
};

// Hold `root`'s content until its first screen is painted, then let it fade
// in. Returns the cancel; a cancelled hold lets go at once, without the fade.
export function holdUntilFirstScreen(
  root: HTMLElement,
  isReady: () => boolean,
  {
    timeoutMs = FIRST_SCREEN_TIMEOUT_MS,
    clock = browserClock,
    painted = firstScreenPainted,
    images = imagesOnScreen,
  }: {
    timeoutMs?: number;
    clock?: RevealClock;
    painted?: (root: Element, ready: boolean) => boolean;
    images?: (root: Element) => HTMLImageElement[];
  } = {},
): () => void {
  root.setAttribute(FIRST_SCREEN_ATTRIBUTE, "pending");
  const start = clock.now();
  let handle: unknown = null;
  let fading: unknown = null;
  let done = false;
  const reveal = () => {
    if (done) return;
    done = true;
    if (takeClaim()) {
      root.removeAttribute(FIRST_SCREEN_ATTRIBUTE);
      return;
    }
    root.setAttribute(FIRST_SCREEN_ATTRIBUTE, "shown");
    fading = clock.later(() => {
      fading = null;
      root.removeAttribute(FIRST_SCREEN_ATTRIBUTE);
    }, FADE_MS);
  };
  const cancel = () => {
    done = true;
    if (handle !== null) clock.cancelFrame(handle);
    if (fading !== null) clock.cancelLater(fading);
    handle = fading = null;
    root.removeAttribute(FIRST_SCREEN_ATTRIBUTE);
  };
  const tick = () => {
    handle = null;
    if (done) return;
    if (clock.now() - start >= timeoutMs) {
      reveal();
      return;
    }
    if (painted(root, isReady())) {
      // A loaded image can still be undecoded; decoding it here keeps the fade
      // from starting on a frame that has no picture in it yet.
      const decoding = images(root).map((img) => img.decode?.().catch(() => {}));
      void Promise.all(decoding).then(reveal);
      return;
    }
    handle = clock.frame(tick);
  };
  handle = clock.frame(tick);
  return cancel;
}

// The hook form: hold the frame each time a new book (`bookKey`) mounts in it.
// A layout effect, so the frame is held in the same commit that mounts the
// pane and no partial frame of it is ever painted.
export function useFirstScreenHold(
  frame: { readonly current: HTMLElement | null },
  bookKey: string | null,
  ready: boolean,
): void {
  const readyRef = useRef(ready);
  readyRef.current = ready;
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root || bookKey === null) return;
    return holdUntilFirstScreen(root, () => readyRef.current);
  }, [frame, bookKey]);
}
