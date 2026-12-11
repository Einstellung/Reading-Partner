// The geometry of a book's flight between its cover and its page (flight.ts).
// A layer is laid out at its end box with transform-origin 0 0 and animated
// from a plain move and scale that puts it over the cover to none (or back),
// so the compositor only ever interpolates one transform.

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

// The single-book shelf card aspect (shelf/topic-shelf.ts COVER_ASPECT).
export const SHELF_COVER_ASPECT = 3 / 4;

// The transform (origin 0 0) that draws a layer laid out at `layout` over the
// box `at`.
export function placeOver(layout: Rect, at: Rect): string {
  const sx = at.width / layout.width;
  const sy = at.height / layout.height;
  return `translate(${at.left - layout.left}px, ${at.top - layout.top}px) scale(${sx}, ${sy})`;
}

// The full uncropped rectangle that `object-cover object-top` (50% 0%) draws for
// an artwork of true `aspect` (width / height) inside `box`.
export function coverArtBox(box: Rect, aspect: number): Rect {
  if (!(box.width > 0) || !(box.height > 0)) return box;
  const boxAspect = box.width / box.height;
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : boxAspect;
  if (a <= boxAspect) {
    return { left: box.left, top: box.top, width: box.width, height: box.width / a };
  }
  const width = box.height * a;
  return { left: box.left + (box.width - width) / 2, top: box.top, width, height: box.height };
}

// Inside an outer clipping layer laid out at `layout` (`overflow: hidden`,
// `transform-origin: 0 0`) that is currently transformed onto `clipAt` via
// `placeOver(layout, clipAt)`, the inner wrapper's `transform`
// (`transform-origin: 0 0`) so a child filling `layout` is drawn on screen at
// `artAt`.
export function placeWithin(layout: Rect, clipAt: Rect, artAt: Rect): string {
  if (!(layout.width > 0) || !(layout.height > 0) || !(clipAt.width > 0) || !(clipAt.height > 0)) {
    return "none";
  }
  const tx = ((artAt.left - clipAt.left) * layout.width) / clipAt.width;
  const ty = ((artAt.top - clipAt.top) * layout.height) / clipAt.height;
  const sx = artAt.width / clipAt.width;
  const sy = artAt.height / clipAt.height;
  return `translate(${tx}px, ${ty}px) scale(${sx}, ${sy})`;
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null;
}

export function union(a: Rect, b: Rect): Rect {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  const right = Math.max(a.left + a.width, b.left + b.width);
  const bottom = Math.max(a.top + a.height, b.top + b.height);
  return { left, top, width: right - left, height: bottom - top };
}

export function rectsClose(a: Rect | null, b: Rect | null, eps = 0.5): boolean {
  if (!a || !b) return a === b;
  return (
    Math.abs(a.left - b.left) <= eps &&
    Math.abs(a.top - b.top) <= eps &&
    Math.abs(a.width - b.width) <= eps &&
    Math.abs(a.height - b.height) <= eps
  );
}

// The page the cover becomes: what of the book's pages is on screen in the
// frame, as one sheet. A PDF's page rasters or an EPUB's page cards are the
// candidates; in a scrolled layout they run past the frame and only the part
// inside it is paper the reader sees. With none on screen it is the frame.
export function paperTarget(frame: Rect, pages: readonly Rect[]): Rect {
  let out: Rect | null = null;
  for (const page of pages) {
    const seen = intersect(page, frame);
    if (seen && seen.width >= 1 && seen.height >= 1) out = out ? union(out, seen) : seen;
  }
  return out ?? frame;
}

// Where the page will be before the reader is there to measure, so the cover
// can leave on the press: the page last measured at this window size, or else
// a sheet of the cover's aspect as tall as the window less a margin, centred
// in it. A wrong guess costs one short glide on landing (flight.ts).
export function predictPaper(
  viewport: { width: number; height: number },
  aspect: number,
  last: { viewport: { width: number; height: number }; paper: Rect } | null,
  margin = 24,
): Rect {
  if (last && last.viewport.width === viewport.width && last.viewport.height === viewport.height) return last.paper;
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const height = Math.max(1, Math.min(viewport.height - 2 * margin, (viewport.width - 2 * margin) / a));
  const width = height * a;
  return { left: (viewport.width - width) / 2, top: (viewport.height - height) / 2, width, height };
}

// The cover drawn on that page: its own aspect, as large as fits inside the
// paper with an inset all round, centred. Uniform, so the art is never
// stretched; the flight scales it by one factor on both axes.
export function coverOnPaper(paper: Rect, aspect: number, inset = 0.08): Rect {
  const pad = Math.min(paper.width, paper.height) * inset;
  const room = { width: Math.max(1, paper.width - 2 * pad), height: Math.max(1, paper.height - 2 * pad) };
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const width = Math.min(room.width, room.height * a);
  const height = width / a;
  return {
    left: paper.left + (paper.width - width) / 2,
    top: paper.top + (paper.height - height) / 2,
    width,
    height,
  };
}

// What to hide on the shelf while the cover is in flight, and so what flies:
// the control the cover fills (the hero's button, with its shadow and spine),
// or the cover cell alone where the control carries more than the cover (a
// topic card's title and its other books).
export function coverHost(cell: Rect, control: Rect | null, eps = 2): "control" | "cell" {
  return control && rectsClose(cell, control, eps) ? "control" : "cell";
}

// Whether a rect is in the viewport enough to fly from.
export function onScreen(r: Rect, viewport: { width: number; height: number }): boolean {
  const seen = intersect(r, { left: 0, top: 0, width: viewport.width, height: viewport.height });
  return !!seen && seen.width * seen.height >= 0.5 * r.width * r.height;
}
