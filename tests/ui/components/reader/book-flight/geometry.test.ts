import { expect, test } from "bun:test";

import {
  coverHost,
  coverOnPaper,
  onScreen,
  paperTarget,
  placeOver,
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
