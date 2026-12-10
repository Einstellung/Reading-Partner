// What a mark on a sheet has to get right without a browser: the page
// coordinates it is painted and pressed in, the shape ink takes on disk, and
// the trip a stroke makes from a live Range to the fields written down and back
// to a Range on the card's own clone of the document.
//
// The measuring half — client rects, carets, the sheet's scale — is a webview's
// and is verified by driving the desktop app; everything below is arithmetic
// and tree walking, which is testable here and is where the mistakes are.

import { describe, expect, test } from "bun:test";
import {
  BODY_BOX,
  PAGE_BOX,
  clampPoint,
  clipRect,
  clipRects,
  pathToPoints,
  pathsBounds,
  pathsHit,
  pointsToPath,
  polylinePoints,
  scaleInkPath,
  popupRect,
  rectsHit,
  shouldAppendInkPoint,
  showsThroughBody,
  lineBands,
  underlineBand,
  unionRect,
  visibleRects,
} from "../../../src/reading/epub/mark-geometry";
import {
  epubInkOf,
  epubSortOffset,
  markKind,
  newEpubInk,
  newEpubMark,
  quoteSelectorAt,
} from "../../../src/reading/epub/annotation";
import { epubRangeCfi, parseEpubRangeCfi, resolveRange, resolveSteps, textSteps } from "../../../src/reading/epub/file/cfi";
import {
  BODY_WIDTH,
  PAGE_GEOMETRY,
  PAGE_HEIGHT,
  PAGE_PAD_X,
  PAGE_PAD_TOP,
  PAGE_PAD_BOTTOM,
  PAGE_WIDTH,
} from "../../../src/reading/epub/page-geometry";
import { parseEpub } from "../../../src/reading/epub/file/parse";
import { createSpineTexts, textMarkOf, type TextMarkContext } from "../../../src/reading/epub/mark-write";
import { characterRuler, paginate } from "../../../src/reading/epub/paginate";
import { blockIndexAt, locateQuote } from "../../../src/reading/epub/reader-logic";
import { createMarkPainter, rangeOfSpan, textRectsOf } from "../../../src/reading/epub/mark-draw";
import { extractDocumentText, runAt } from "../../../src/reading/epub/file/text";
import { annotationPage } from "../../../src/platform/app/reader-contract";
import { buildEpub, prose } from "./fixture";

// ---------------------------------------------------------------- geometry --

describe("a mark is clipped to the text block, not to the sheet", () => {
  test("a rect inside the body survives whole", () => {
    const r = { left: 100, top: 200, width: 60, height: 18 };
    expect(clipRect(r)).toEqual(r);
  });

  test("the part of a line that ran into the next column is cut off", () => {
    // The layout lays the next page's column beside this one; the clip box
    // hides it, and a rect painted there would sit in the margin.
    const next = { left: BODY_BOX.right + 20, top: 300, width: 80, height: 18 };
    expect(clipRect(next)).toBeNull();
  });

  test("a rect straddling the foot keeps only what is on the page", () => {
    const straddling = { left: 100, top: BODY_BOX.bottom - 10, width: 60, height: 40 };
    expect(clipRect(straddling)).toEqual({ left: 100, top: BODY_BOX.bottom - 10, width: 60, height: 10 });
  });

  test("clipRects drops what is gone and keeps the order of what is left", () => {
    const rects = [
      { left: 100, top: 200, width: 60, height: 18 },
      { left: BODY_BOX.right + 50, top: 200, width: 60, height: 18 },
      { left: 120, top: 240, width: 30, height: 18 },
    ];
    expect(clipRects(rects).map((r) => r.left)).toEqual([100, 120]);
  });

  // A line in the column beside this one, in page coordinates: the column is
  // BODY_WIDTH wide and the body starts PAGE_PAD_X in, so a line ending three
  // pixels short of the previous column's right edge is painted at
  // 48 + (BODY_WIDTH - 185) - BODY_WIDTH. This is the rect measured on page 23
  // of 具身智能 for the quote the reader cited (docs/pitfall/283) — a wide table
  // sliced by the multicol had put the words after it in a column to the left
  // of the words before it.
  const previousColumn = { left: PAGE_PAD_X - 185, top: 284, width: 182, height: 22 };
  const nextColumn = { left: PAGE_PAD_X + BODY_WIDTH + 12, top: 300, width: 160, height: 22 };
  const onThisPage = { left: 100, top: 300, width: 200, height: 22 };

  test("a quote in the neighbouring column shows nothing of itself", () => {
    expect(previousColumn.left).toBe(-137);
    expect(showsThroughBody([previousColumn])).toBe(false);
    expect(showsThroughBody([nextColumn])).toBe(false);
    expect(clipRects([previousColumn, nextColumn])).toEqual([]);
  });

  test("the sheet's own frame would have called that same quote visible", () => {
    // Why the frame is the wrong box to ask: the previous column's last 48
    // page-pixels lie in the sheet's left margin and the next column's first
    // 48 in its right one, so both rects touch the sheet while every word they
    // belong to is on another page. Asked this way the sheet never moves and
    // the highlight is painted at left -137.
    const touchesSheet = (r: { left: number; width: number }) => r.left + r.width >= 0 && r.left <= PAGE_WIDTH;
    expect(touchesSheet(previousColumn)).toBe(true);
    expect(touchesSheet(nextColumn)).toBe(true);
  });

  test("a quote broken over the column foot stays where it is", () => {
    // Part of it is on this page and the rest continues in the next column:
    // the sheet must not follow the tail, and only the visible part is painted.
    expect(showsThroughBody([onThisPage, nextColumn])).toBe(true);
    expect(visibleRects([onThisPage, nextColumn])).toEqual([onThisPage]);
  });

  test("a line ending on the body's left edge is a hairline, not a sighting", () => {
    // Page 63 of the same book: the whole quote is in the previous column and
    // its first line ends within half a pixel of the body's left edge, which
    // the sheet's scale divided back out of the client rect puts just inside.
    // Counting that as visible leaves the sheet where it is and paints a band
    // 0.4px wide.
    const hairline = { left: PAGE_PAD_X - 384, top: 699, width: 384.4, height: 22 };
    const cut = clipRects([hairline]);
    expect(cut).toHaveLength(1);
    expect(cut[0].width).toBeCloseTo(0.4, 5);
    expect(showsThroughBody([hairline])).toBe(false);
    expect(visibleRects([hairline])).toEqual([]);
  });

  test("the body box is the page's margins, and ink may use the whole sheet", () => {
    expect(BODY_BOX.left).toBe(PAGE_PAD_X);
    expect(BODY_BOX.top).toBe(PAGE_PAD_TOP);
    expect(BODY_BOX.bottom).toBe(PAGE_HEIGHT - PAGE_PAD_BOTTOM);
    expect(PAGE_BOX).toEqual({ left: 0, top: 0, right: PAGE_WIDTH, bottom: PAGE_HEIGHT });
    expect(clampPoint({ x: -40, y: PAGE_HEIGHT + 90 })).toEqual({ x: 0, y: PAGE_HEIGHT });
  });
});

// The sheet the first paged release cut on, which some books on disk still
// name. Same margins and same type; a smaller sheet, so a smaller text block.
const SIX_BY_NINE = {
  width: 576,
  height: 864,
  padX: 48,
  padTop: 56,
  padBottom: 56,
  fontSize: 16,
  lineHeight: 1.55,
  fonts: "noto-serif-1",
};

describe("ink carried from one sheet to another", () => {
  test("the corners of the old text block land on the corners of the new one", () => {
    const oldTopLeft = [SIX_BY_NINE.padX, SIX_BY_NINE.padTop];
    const oldBottomRight = [SIX_BY_NINE.width - SIX_BY_NINE.padX, SIX_BY_NINE.height - SIX_BY_NINE.padBottom];
    const moved = scaleInkPath(SIX_BY_NINE, PAGE_GEOMETRY, [...oldTopLeft, ...oldBottomRight]);
    expect(moved).toEqual([PAGE_PAD_X, PAGE_PAD_TOP, PAGE_WIDTH - PAGE_PAD_X, PAGE_HEIGHT - PAGE_PAD_BOTTOM]);
  });

  test("a stroke keeps where it sat in the block, proportionally", () => {
    // A quarter across and a half down the old block is a quarter across and a
    // half down the new one, whatever the two blocks measure.
    const x = SIX_BY_NINE.padX + (SIX_BY_NINE.width - 2 * SIX_BY_NINE.padX) * 0.25;
    const y = SIX_BY_NINE.padTop + (SIX_BY_NINE.height - SIX_BY_NINE.padTop - SIX_BY_NINE.padBottom) * 0.5;
    const [mx, my] = scaleInkPath(SIX_BY_NINE, PAGE_GEOMETRY, [x, y]);
    expect((mx - PAGE_PAD_X) / (PAGE_WIDTH - 2 * PAGE_PAD_X)).toBeCloseTo(0.25, 6);
    expect((my - PAGE_PAD_TOP) / (PAGE_HEIGHT - PAGE_PAD_TOP - PAGE_PAD_BOTTOM)).toBeCloseTo(0.5, 6);
  });

  test("a stroke that ran off the sheet is held on it, and the same paper is a no-op", () => {
    expect(scaleInkPath(SIX_BY_NINE, PAGE_GEOMETRY, [-500, -500])).toEqual([0, 0]);
    expect(scaleInkPath(SIX_BY_NINE, PAGE_GEOMETRY, [9000, 9000])).toEqual([PAGE_WIDTH, PAGE_HEIGHT]);
    expect(scaleInkPath(PAGE_GEOMETRY, PAGE_GEOMETRY, [100, 200, 300.25, 400])).toEqual([
      100, 200, 300.3, 400,
    ]);
  });
});

describe("what is painted for a stroke", () => {
  test("an underline is a band at the foot of the line, not the whole line", () => {
    const line = { left: 60, top: 100, width: 200, height: 20 };
    expect(underlineBand(line, 2)).toEqual({ left: 60, top: 118, width: 200, height: 2 });
  });

  test("a band never grows past a line shorter than itself", () => {
    expect(underlineBand({ left: 0, top: 0, width: 10, height: 1 }, 4)).toEqual({
      left: 0,
      top: 0,
      width: 10,
      height: 1,
    });
  });

  test("the selection outline is drawn around every line of the mark", () => {
    const box = unionRect([
      { left: 100, top: 100, width: 50, height: 20 },
      { left: 60, top: 130, width: 200, height: 20 },
    ]);
    expect(box).toEqual({ left: 60, top: 100, width: 200, height: 50 });
    expect(unionRect([])).toBeNull();
  });
});

// Range.getClientRects() on "…to tempt <em>me</em>; and I am…" (docs/pitfall/444):
// the <em> box and the text inside it come back as two rects over one word.
const ITALIC_LINE = [
  { left: 60, top: 100, width: 180, height: 22 },
  { left: 240, top: 100, width: 30, height: 22 },
  { left: 240.4, top: 100.5, width: 29, height: 21 },
  { left: 270, top: 100, width: 200, height: 22 },
];

describe("each spot of a line is painted once", () => {
  test("a word in its own element and its text become one band with the line", () => {
    expect(lineBands(ITALIC_LINE)).toEqual([{ left: 60, top: 100, width: 410, height: 22 }]);
  });

  test("lines stay lines, even when a tight line height lets their boxes touch", () => {
    const bands = lineBands([
      { left: 60, top: 100, width: 400, height: 22 },
      { left: 60, top: 120, width: 300, height: 22 },
    ]);
    expect(bands).toEqual([
      { left: 60, top: 100, width: 400, height: 22 },
      { left: 60, top: 120, width: 300, height: 22 },
    ]);
  });

  test("a real gap on a line stays a gap", () => {
    const bands = lineBands([
      { left: 300, top: 100, width: 40, height: 22 },
      { left: 60, top: 100, width: 100, height: 22 },
    ]);
    expect(bands).toEqual([
      { left: 60, top: 100, width: 100, height: 22 },
      { left: 300, top: 100, width: 40, height: 22 },
    ]);
  });

  test("the quote band and a highlight both paint the merged line", () => {
    const owner = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
    const painter = createMarkPainter(owner);
    const quote = owner.createElement("div");
    painter.drawQuote(quote, ITALIC_LINE);
    expect(quote.children.length).toBe(1);
    for (const kind of ["highlight", "underline"] as const) {
      const marks = owner.createElement("div");
      painter.drawStroke(marks, kind, ITALIC_LINE, "#ffd400");
      expect(marks.children.length).toBe(1);
    }
  });
});

describe("pressing a mark", () => {
  const rects = [{ left: 100, top: 100, width: 80, height: 20 }];

  test("a press inside the words hits", () => {
    expect(rectsHit(rects, { x: 140, y: 110 })).toBe(true);
  });

  test("a press just outside still hits, a press well outside does not", () => {
    expect(rectsHit(rects, { x: 182, y: 110 }, 3)).toBe(true);
    expect(rectsHit(rects, { x: 220, y: 110 }, 3)).toBe(false);
    expect(rectsHit(rects, { x: 140, y: 60 }, 3)).toBe(false);
  });

  test("a press near an ink stroke hits, one away from it does not", () => {
    const stroke = [[10, 10, 60, 10, 60, 60]];
    expect(pathsHit(stroke, { x: 35, y: 12 }, 4)).toBe(true);
    expect(pathsHit(stroke, { x: 60, y: 40 }, 4)).toBe(true);
    expect(pathsHit(stroke, { x: 35, y: 40 }, 4)).toBe(false);
  });

  test("a stroke of one point is a dot with a radius", () => {
    expect(pathsHit([[20, 20]], { x: 22, y: 21 }, 4)).toBe(true);
    expect(pathsHit([[20, 20]], { x: 40, y: 20 }, 4)).toBe(false);
  });

  test("the popup is anchored on the mark in viewport coordinates", () => {
    // A sheet at (30, 50) drawn at half scale.
    const toViewport = (p: { x: number; y: number }) => ({ x: 30 + p.x * 0.5, y: 50 + p.y * 0.5 });
    expect(popupRect({ left: 100, top: 200, width: 80, height: 20 }, toViewport)).toEqual([80, 150, 120, 160]);
  });
});

// --------------------------------------------------------------------- ink --

describe("a free stroke on a sheet", () => {
  test("points go to a flat path and back", () => {
    const points = [
      { x: 10.04, y: 20.06 },
      { x: 30, y: 40 },
    ];
    const flat = pointsToPath(points);
    expect(flat).toEqual([10, 20.1, 30, 40]);
    expect(pathToPoints(flat)).toEqual([
      { x: 10, y: 20.1 },
      { x: 30, y: 40 },
    ]);
    expect(polylinePoints(flat)).toBe("10,20.1 30,40");
  });

  test("a stroke records a point only once the pen has moved", () => {
    expect(shouldAppendInkPoint(undefined, { x: 0, y: 0 })).toBe(true);
    expect(shouldAppendInkPoint({ x: 10, y: 10 }, { x: 10.5, y: 10.5 })).toBe(false);
    expect(shouldAppendInkPoint({ x: 10, y: 10 }, { x: 12, y: 10 })).toBe(true);
  });

  test("the strokes' bounds are what a press and a selection are tested against", () => {
    expect(pathsBounds([[10, 20, 40, 60], [5, 90]])).toEqual({ left: 5, top: 20, width: 35, height: 70 });
    expect(pathsBounds([])).toBeNull();
  });

  test("the entry written down carries the page, the points and the width", () => {
    const ink = newEpubInk({
      id: "i1",
      color: "#a28ae5",
      paths: [[10, 20, 30, 40]],
      width: 2,
      pageIndex: 6,
      pageLabel: "12",
      spineIndex: 3,
      charOffset: 900,
      authorName: "Reading-Partner",
      now: "2026-09-09T00:00:00.000Z",
    });
    expect(ink.type).toBe("ink");
    expect(ink.position).toEqual({ pageIndex: 6, paths: [[10, 20, 30, 40]], width: 2 });
    expect(ink.sortIndex).toBe("00003|0000900");
    expect(ink.pageLabel).toBe("12");
    // The page reads off an EPUB stroke the way it reads off a PDF one.
    expect(annotationPage(ink as { position?: { pageIndex?: number } })).toBe(7);
    expect(markKind(ink)).toBe("ink");
    expect(epubInkOf(ink)).toEqual({ pageIndex: 6, paths: [[10, 20, 30, 40]], width: 2 });
  });

  test("a stroke with nothing drawable in it is not a stroke", () => {
    expect(epubInkOf({ position: { pageIndex: 1, paths: [], width: 2 } })).toBeNull();
    expect(epubInkOf({ position: { pageIndex: 1, paths: [[1]], width: 2 } })).toBeNull();
    expect(epubInkOf({ position: { pageIndex: 1 } })).toBeNull();
    expect(epubInkOf(null)).toBeNull();
  });

  test("the three text pens are drawn, everything else is not", () => {
    expect(markKind({ type: "highlight" })).toBe("highlight");
    expect(markKind({ type: "underline" })).toBe("underline");
    expect(markKind({ type: "note" })).toBeNull();
  });
});

// ------------------------------------------------------------- the anchors --

// The book the write path is exercised on. A card holds a clone of the very
// same sanitized tree, so a second parse of the same markup stands in for one.
async function book() {
  const parsed = parseEpub(
    buildEpub({
      docs: [
        { name: "c1.xhtml", body: `<h1>One</h1>${prose(6, 300)}` },
        { name: "c2.xhtml", body: `<h1>Two</h1><p>alpha beta gamma</p>${prose(5, 260)}` },
      ],
    }),
  );
  return parsed;
}

function cloneOf(html: string): Element {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "application/xhtml+xml");
  const root = doc.documentElement;
  if (!root) throw new Error("no content root");
  return root;
}

// A Range over a span of the text, on whichever copy of the tree `root` is.
function rangeOn(root: Element, span: { start: number; end: number }): Range {
  const text = extractDocumentText(root);
  const from = runAt(text.runs, span.start);
  const to = runAt(text.runs, span.end);
  if (!from || !to) throw new Error("no runs");
  const range = root.ownerDocument.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return range;
}

async function writer() {
  const parsed = await book();
  const pagination = await paginate(parsed, characterRuler(250));
  const spineOf = createSpineTexts(parsed);
  const ctx = (spine: number, over: Partial<TextMarkContext> = {}): TextMarkContext => ({
    spine,
    stroke: "highlight",
    color: "#ffd400",
    spineOf,
    pagination,
    authorName: "Reader",
    now: "2026-09-25T08:00:00.000Z",
    id: "m1",
    ...over,
  });
  return { parsed, pagination, spineOf, ctx };
}

describe("a stroke becomes a mark and is found again", () => {
  test("a stroke on a view's clone is written with the ingestion tree's offsets", async () => {
    const { parsed, pagination, ctx } = await writer();
    const pages = new Set<number>();
    for (const doc of parsed.docs) {
      // The view's tree: the same markup parsed a second time, so no node in
      // it is a key of the ingestion tree's offset index (pitfall 267).
      const clone = cloneOf(doc.html);
      for (const start of [12, 180, 500]) {
        const span = { start, end: start + 40 };
        const range = rangeOn(clone, span);
        const mark = textMarkOf(range, ctx(doc.index));
        expect(mark).not.toBeNull();
        if (!mark) continue;

        const pageIndex = blockIndexAt(pagination, doc.index, span.start);
        pages.add(pageIndex);
        expect(epubSortOffset(mark.sortIndex)).toBe(span.start);
        expect(mark.text).toBe(doc.text.text.slice(span.start, span.end));
        expect(annotationPage(mark as { position?: { pageIndex?: number } })).toBe(pageIndex + 1);
        expect(mark.pageLabel).toBe(String(pageIndex + 1));
        expect(mark).toMatchObject({
          id: "m1",
          type: "highlight",
          color: "#ffd400",
          authorName: "Reader",
          dateCreated: "2026-09-25T08:00:00.000Z",
        });

        // The CFI names the same words on the ingestion tree and on the clone.
        const cfi = (mark.position as { value: string }).value;
        const parsedCfi = parseEpubRangeCfi(cfi);
        expect(parsedCfi?.spineIndex).toBe(doc.index);
        if (!parsedCfi) continue;
        expect(resolveRange(doc.doc.documentElement!, parsedCfi)?.toString()).toBe(range.toString());
        expect(resolveRange(clone, parsedCfi)?.toString()).toBe(range.toString());
      }
    }
    // Offsets that fell back to 0 would put every mark on its document's first page.
    expect(pages.size).toBeGreaterThan(2);
  });

  test("the stroke and the printed page number are the ones handed in", async () => {
    const { parsed, pagination, ctx } = await writer();
    const printed = { ...pagination, blocks: pagination.blocks.map((b, i) => ({ ...b, label: `p${i}` })) };
    const doc = parsed.docs[1];
    const span = { start: 300, end: 330 };
    const mark = textMarkOf(rangeOn(cloneOf(doc.html), span), ctx(doc.index, { stroke: "underline", pagination: printed }));
    expect(mark?.type).toBe("underline");
    expect(mark?.pageLabel).toBe(`p${blockIndexAt(pagination, doc.index, span.start)}`);
  });

  test("a stroke on no words, or off the book, writes nothing", async () => {
    const { parsed, ctx } = await writer();
    const doc = parsed.docs[0];
    const clone = cloneOf(doc.html);

    const collapsed = rangeOn(clone, { start: 50, end: 50 });
    expect(collapsed.collapsed).toBe(true);
    expect(textMarkOf(collapsed, ctx(doc.index))).toBeNull();

    const gap = doc.text.text.indexOf(" ", 30);
    expect(textMarkOf(rangeOn(clone, { start: gap, end: gap + 1 }), ctx(doc.index))).toBeNull();

    const words = rangeOn(clone, { start: 30, end: 60 });
    expect(textMarkOf(words, ctx(7))).toBeNull();

    const loose = clone.ownerDocument.createElement("div");
    loose.textContent = "words outside any content root";
    const outside = clone.ownerDocument.createRange();
    outside.setStart(loose.firstChild!, 0);
    outside.setEnd(loose.firstChild!, 5);
    expect(textMarkOf(outside, ctx(doc.index))).toBeNull();
  });

  test("a spine item's text is indexed once, on the ingestion tree", async () => {
    const { parsed, spineOf } = await writer();
    const first = spineOf(1);
    expect(first).not.toBeNull();
    expect(spineOf(1)).toBe(first);
    expect(first?.root).toBe(parsed.docs[1].doc.documentElement!);
    expect(first?.idref).toBe(parsed.docs[1].idref);
    expect(first?.text).toBe(parsed.docs[1].text);
    expect(spineOf(9)).toBeNull();
  });

  test("the repair walks a quote's span onto the card without a stored CFI", async () => {
    const parsed = await book();
    const doc = parsed.docs[0];
    const span = { start: 40, end: 96 };
    const quote = quoteSelectorAt(doc.text.text, span);
    expect(quote.exact.length).toBe(56);

    // What the layer does when a stored CFI stops resolving: the span found by
    // the quote, turned into steps on the ingestion tree and resolved on the
    // card's.
    const from = runAt(doc.text.runs, span.start);
    const to = runAt(doc.text.runs, span.end);
    if (!from || !to) throw new Error("no runs");
    const startLocal = textSteps(from.node, from.offset);
    const endLocal = textSteps(to.node, to.offset);
    expect(startLocal).not.toBeNull();
    expect(endLocal).not.toBeNull();
    if (startLocal === null || endLocal === null) return;
    const cfi = epubRangeCfi(doc.index, doc.idref, startLocal, endLocal);
    const clone = cloneOf(doc.html);
    const back = parseEpubRangeCfi(cfi);
    if (!back) throw new Error("no parse");
    const a = resolveSteps(clone, back.start.steps, back.start.offset);
    const b = resolveSteps(clone, back.end.steps, back.end.offset);
    if (!a || !b) throw new Error("no resolve");
    const range = clone.ownerDocument.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    expect(range.toString().replace(/\s+/g, "")).toBe(quote.exact.replace(/\s+/g, ""));
  });

  test("a card's own extraction agrees with the ingestion's, character for character", async () => {
    const parsed = await book();
    for (const doc of parsed.docs) {
      expect(extractDocumentText(cloneOf(doc.html)).text).toBe(doc.text.text);
    }
  });

  test("a text mark and a stroke on the same page answer the same page number", () => {
    const mark = newEpubMark({
      id: "m1",
      stroke: "highlight",
      color: "#ffd400",
      cfi: "epubcfi(/6/4!/4/2,/1:0,/1:10)",
      spineIndex: 1,
      span: { start: 100, end: 110 },
      pageIndex: 4,
      pageLabel: "9",
      quote: { type: "TextQuoteSelector", exact: "ten chars.", prefix: "", suffix: "" },
      authorName: "Reading-Partner",
      now: "2026-09-09T00:00:00.000Z",
    });
    const ink = newEpubInk({
      id: "i1",
      color: "#a28ae5",
      paths: [[1, 2, 3, 4]],
      width: 2,
      pageIndex: 4,
      pageLabel: "9",
      spineIndex: 1,
      charOffset: 80,
      authorName: "Reading-Partner",
      now: "2026-09-09T00:00:00.000Z",
    });
    expect(annotationPage(mark as { position?: { pageIndex?: number } })).toBe(5);
    expect(annotationPage(ink as { position?: { pageIndex?: number } })).toBe(5);
    expect(mark.pageLabel).toBe(ink.pageLabel);
  });
});

describe("a cited quote on a view's clone", () => {
  test("is found on the ingestion text and carried onto the clone by CFI", async () => {
    const { parsed, pagination, spineOf } = await writer();
    const doc = parsed.docs[1];
    const quote = "alpha beta gamma";
    const page = pagination.blocks.findIndex((b) => b.spine === doc.index);
    const spot = locateQuote(pagination, (s) => parsed.docs[s]?.text.text, page, quote);
    expect(spot?.spine).toBe(doc.index);
    const spine = spineOf(doc.index);
    if (!spot || !spine) throw new Error("not found");
    // A second parse: no node of it is a key of the ingestion tree's index (pitfall 267).
    const clone = cloneOf(doc.html);
    const range = rangeOfSpan(
      {
        rangeOfCfi: (cfi) => {
          const parsedCfi = parseEpubRangeCfi(cfi);
          return parsedCfi ? resolveRange(clone, parsedCfi) : null;
        },
        spine: () => spine,
      },
      spine,
      spot,
    );
    expect(range?.toString()).toBe(quote);
    expect(range?.startContainer.ownerDocument).toBe(clone.ownerDocument);
  });

  test("is banded in the PDF side's violet, whichever view draws it", () => {
    const owner = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
    const layer = owner.createElement("div");
    createMarkPainter(owner).drawQuote(layer, [
      { left: 10, top: 20, width: 100, height: 18 },
      { left: 10, top: 40, width: 60, height: 18 },
    ]);
    expect(layer.children.length).toBe(2);
    const band = layer.children[0] as HTMLElement;
    expect(band.style.left).toBe("10px");
    expect(band.style.top).toBe("20px");
    expect(band.style.opacity).toBe("0.24");
    // #4a3a9e, as the DOM serialises it.
    expect(band.style.background).toBe("rgb(74, 58, 158)");
  });
});

// docs/pitfall/675: a range's own client rects hold the border box of every
// element it wholly contains, a whole paragraph for a selection across it.
describe("the boxes of a range are its text's", () => {
  const owner = new DOMParser().parseFromString(
    '<div><p id="a">alpha beta</p><p id="b"><em>gamma</em> delta</p><p id="c">omega</p></div>',
    "text/html",
  );
  const text = (id: string) => owner.getElementById(id)!.firstChild!;
  function measured(range: Range): string[] {
    const pieces: string[] = [];
    textRectsOf(range, (piece) => {
      expect(piece.startContainer.nodeType).toBe(3);
      pieces.push(`${(piece.startContainer as Text).data}:${piece.startOffset}-${piece.endOffset}`);
      return [];
    });
    return pieces;
  }

  test("a range across paragraphs measures each text node, cut at both ends, and no element", () => {
    const range = owner.createRange();
    range.setStart(text("a"), 6);
    range.setEnd(text("c"), 2);
    expect(measured(range)).toEqual(["alpha beta:6-10", "gamma:0-5", " delta:0-6", "omega:0-2"]);
  });

  test("a range inside one text node is that piece", () => {
    const range = owner.createRange();
    range.setStart(text("a"), 1);
    range.setEnd(text("a"), 4);
    expect(measured(range)).toEqual(["alpha beta:1-4"]);
  });

  test("a range that starts and ends on element boundaries takes the text between", () => {
    const range = owner.createRange();
    range.setStart(owner.getElementById("b")!, 0);
    range.setEnd(owner.getElementById("c")!, 0);
    expect(measured(range)).toEqual(["gamma:0-5", " delta:0-6"]);
  });

  test("the measured boxes are what comes back", () => {
    const range = owner.createRange();
    range.setStart(text("a"), 0);
    range.setEnd(text("c"), 2);
    const box = { left: 1, top: 2, width: 3, height: 4 } as DOMRect;
    expect(textRectsOf(range, () => [box])).toEqual([box, box, box, box]);
  });
});
