import { expect, test } from "bun:test";

import {
  coverArtBox,
  coverHost,
  coverOnPaper,
  onScreen,
  paperTarget,
  placeOver,
  placeWithin,
  predictPaper,
  rectsClose,
  type Rect,
} from "../../../../../src/ui/components/reader/book-flight/geometry";

test("a layer laid out at the page is put over the cover by a move and a scale", () => {
  const layout: Rect = { left: 100, top: 50, width: 400, height: 600 };
  const from: Rect = { left: 10, top: 20, width: 40, height: 60 };
  expect(placeOver(layout, from)).toBe("translate(-90px, -30px) scale(0.1, 0.1)");
  expect(placeOver(layout, layout)).toBe("translate(0px, 0px) scale(1, 1)");
});

test("the paper is what of the pages is on screen in the frame, or the frame", () => {
  const frame: Rect = { left: 0, top: 0, width: 1280, height: 800 };
  // A scrolled PDF: page one runs past the frame, page two starts below it.
  expect(paperTarget(frame, [{ left: 0, top: 4, width: 1280, height: 1656 }, { left: 0, top: 1668, width: 1280, height: 1656 }]))
    .toEqual({ left: 0, top: 4, width: 1280, height: 796 });
  // One card in a paged layout.
  const card = { left: 340, top: 40, width: 600, height: 720 };
  expect(paperTarget(frame, [card, { left: 1300, top: 40, width: 600, height: 720 }])).toEqual(card);
  // A flowing EPUB: chapters stacked, the screen shows two of them.
  expect(paperTarget({ left: 0, top: 0, width: 390, height: 844 }, [
    { left: 0, top: 0, width: 390, height: 582 },
    { left: 0, top: 582, width: 390, height: 1585 },
  ])).toEqual({ left: 0, top: 0, width: 390, height: 844 });
  // Nothing laid out yet.
  expect(paperTarget(frame, [])).toEqual(frame);
});

test("the cover on the paper keeps its aspect and its inset", () => {
  const paper: Rect = { left: 0, top: 0, width: 1280, height: 800 };
  const c = coverOnPaper(paper, 19 / 29);
  expect(Math.abs(c.width / c.height - 19 / 29)).toBeLessThan(1e-9);
  expect(c.height).toBeCloseTo(800 - 2 * 64);
  expect(c.left + c.width / 2).toBeCloseTo(640);
  // A wide cover on a tall phone page is held by the width.
  const phone = coverOnPaper({ left: 0, top: 0, width: 390, height: 844 }, 2);
  expect(phone.width).toBeCloseTo(390 - 2 * 390 * 0.08);
  // The start transform for a layer at that box onto a cover of the same
  // aspect is uniform: no stretch.
  const from: Rect = { left: 265, top: 143, width: 190, height: 290 };
  const [sx, sy] = /scale\(([^,]+), ([^)]+)\)/.exec(placeOver(c, { ...from, height: from.width / (19 / 29) }))!
    .slice(1)
    .map(Number);
  expect(sx).toBeCloseTo(sy);
});

test("the whole control flies when the cover fills it, else just the cell", () => {
  const cell: Rect = { left: 265, top: 143, width: 188, height: 293 };
  expect(coverHost(cell, { ...cell, width: 189 })).toBe("control");
  expect(coverHost(cell, { left: 250, top: 130, width: 400, height: 400 })).toBe("cell");
  expect(coverHost(cell, null)).toBe("cell");
});

test("a cover half off screen is not flown from", () => {
  const vp = { width: 1280, height: 800 };
  expect(onScreen({ left: 10, top: 10, width: 100, height: 100 }, vp)).toBe(true);
  expect(onScreen({ left: 10, top: 760, width: 100, height: 100 }, vp)).toBe(false);
  expect(rectsClose(null, null)).toBe(true);
});

test("the predicted page is the last one landed at this window size", () => {
  const paper = { left: 300, top: 60, width: 700, height: 820 };
  const last = { viewport: { width: 1440, height: 900 }, paper };
  expect(predictPaper({ width: 1440, height: 900 }, 0.7, last)).toEqual(paper);
});

test("at another window size the prediction is a centred sheet of the cover's aspect inside a margin", () => {
  const last = { viewport: { width: 1440, height: 900 }, paper: { left: 0, top: 0, width: 1, height: 1 } };
  const r = predictPaper({ width: 1200, height: 800 }, 0.75, last, 24);
  expect(r.height).toBe(752);
  expect(r.width).toBeCloseTo(564);
  expect(r.left + r.width / 2).toBeCloseTo(600);
  expect(r.top).toBe(24);
  const narrow = predictPaper({ width: 393, height: 852 }, 0.75, null, 24);
  expect(narrow.width).toBeCloseTo(345);
  expect(narrow.left).toBeCloseTo(24);
});

test("coverArtBox recovers the full uncropped artwork rect for object-cover object-top", () => {
  const cell34: Rect = { left: 100, top: 200, width: 219, height: 292 };
  // Tall cover (1125x1724) inside a 3:4 cell keeps its width and top, expanding downward.
  const tallAspect = 1125 / 1724;
  const tall = coverArtBox(cell34, tallAspect);
  expect(tall.left).toBe(100);
  expect(tall.top).toBe(200);
  expect(tall.width).toBe(219);
  expect(tall.height).toBeCloseTo(219 / tallAspect);

  // Wide cover (4:3) inside a 19:29 hero box keeps its height and centres horizontally.
  const heroBox: Rect = { left: 84, top: 144, width: 190, height: 290 };
  const wide = coverArtBox(heroBox, 4 / 3);
  expect(wide.top).toBe(144);
  expect(wide.height).toBe(290);
  expect(wide.width).toBeCloseTo(290 * (4 / 3));
  expect(wide.left).toBeCloseTo(84 - (wide.width - 190) / 2);

  // Matching aspect returns the box unchanged.
  expect(coverArtBox(cell34, 3 / 4)).toEqual(cell34);
});

test("placeWithin composes with placeOver to map a layout box onto the uncropped art rect", () => {
  const layout: Rect = { left: 100, top: 60, width: 500, height: 766 };
  const clipAt: Rect = { left: 85, top: 287, width: 219, height: 292 };
  const artAt = coverArtBox(clipAt, 1125 / 1724);

  const outer = placeOver(layout, clipAt);
  const inner = placeWithin(layout, clipAt, artAt);
  const parse = (t: string) => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+), ([-\d.]+)\)/.exec(t)!;
    return { tx: Number(m[1]), ty: Number(m[2]), sx: Number(m[3]), sy: Number(m[4]) };
  };
  const o = parse(outer);
  const i = parse(inner);

  // Composed transform from layout-local (x, y) -> viewport:
  // x_screen = layout.left + o.tx + o.sx * (i.tx + i.sx * x)
  // y_screen = layout.top + o.ty + o.sy * (i.ty + i.sy * y)
  const map = (x: number, y: number) => ({
    x: layout.left + o.tx + o.sx * (i.tx + i.sx * x),
    y: layout.top + o.ty + o.sy * (i.ty + i.sy * y),
  });
  const tl = map(0, 0);
  const br = map(layout.width, layout.height);
  expect(tl.x).toBeCloseTo(artAt.left, 4);
  expect(tl.y).toBeCloseTo(artAt.top, 4);
  expect(br.x).toBeCloseTo(artAt.left + artAt.width, 4);
  expect(br.y).toBeCloseTo(artAt.top + artAt.height, 4);

  expect(placeWithin(layout, clipAt, clipAt)).toBe("translate(0px, 0px) scale(1, 1)");
});
