import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { init } from "@embedpdf/pdfium";
import { PdfiumNative } from "@embedpdf/engines/pdfium";
import type { PdfPageGeometry } from "@embedpdf/models";
import {
  blockShown,
  mergeLines,
  pickTopPassage,
  type Box,
  type LineBox,
} from "../../../src/reading/engine/top-passage";
import { pdfParagraphs, pdfQuoteInView } from "../../../src/reading/engine/pdf-passage";
import { foldSpace, passageOpening } from "../../../src/reading/session/reading-here";

const PARA = "It was on a dreary night of November that I beheld the accomplishment of my toils.";
const NEXT = "How can I describe my emotions at this catastrophe, or how delineate the wretch?";
const VIEW: Box = { left: 0, top: 44, right: 1000, bottom: 900 };
const LINE = 24;

// `count` lines of a block starting at `top`, all on the sheet unless `off`
// names lines laid out in a column the sheet does not show.
function lines(top: number, count: number, off: number[] = []): LineBox[] {
  return Array.from({ length: count }, (_, i) => ({
    left: 100,
    right: 800,
    top: top + i * LINE,
    bottom: top + (i + 1) * LINE,
    onSheet: !off.includes(i),
  }));
}

describe("which block is at the top", () => {
  test("a block whose top edge is in the view is the one being read", () => {
    const blocks = [{ text: NEXT, lines: lines(60, 6) }];
    expect(pickTopPassage(blocks, VIEW)?.block.text).toBe(NEXT);
  });

  test("the tail of a paragraph from the page before is passed over when it is the lesser part", () => {
    // Ten lines, the first seven in the previous column, the last three at the
    // top of this sheet: its top edge is not on screen and 3/10 is not half.
    const tail = lines(-7 * LINE + 60, 10, [0, 1, 2, 3, 4, 5, 6]);
    const blocks = [
      { text: PARA, lines: tail },
      { text: NEXT, lines: lines(60 + 3 * LINE, 6) },
    ];
    expect(pickTopPassage(blocks, VIEW)?.block.text).toBe(NEXT);
  });

  test("a paragraph scrolled up under the top bar counts while more than half of it shows", () => {
    // Ten lines from y=-40: the first four are above the view, six are in it.
    const blocks = [
      { text: PARA, lines: lines(44 - 4 * LINE, 10) },
      { text: NEXT, lines: lines(44 + 6 * LINE, 6) },
    ];
    expect(pickTopPassage(blocks, VIEW)?.block.text).toBe(PARA);
  });

  test("…and not once less than half of it does", () => {
    const blocks = [
      { text: PARA, lines: lines(44 - 6 * LINE, 10) },
      { text: NEXT, lines: lines(44 + 4 * LINE, 6) },
    ];
    expect(pickTopPassage(blocks, VIEW)?.block.text).toBe(NEXT);
  });

  test("a first line cut by the top of the view is on screen only when half of it shows", () => {
    expect(blockShown(lines(44 - LINE / 2 + 1, 6), VIEW)).toBe(true);
    // Its first line mostly hidden, and 5 of 10 lines is not more than half.
    expect(blockShown(lines(44 - 5 * LINE - 2, 10), VIEW)).toBe(false);
  });

  test("lines the sheet clips away never count, wherever they sit", () => {
    // The neighbouring column lays the previous page's paragraph out at the
    // same height as the top of this one: it is not on the sheet.
    const blocks = [
      { text: PARA, lines: lines(60, 8, [0, 1, 2, 3, 4, 5, 6, 7]) },
      { text: NEXT, lines: lines(60, 6) },
    ];
    expect(pickTopPassage(blocks, VIEW)?.block.text).toBe(NEXT);
  });

  test("passes over a heading to the prose under it, and falls back to it alone", () => {
    const heading = { text: "Chapter 5", lines: lines(80, 1) };
    expect(pickTopPassage([heading, { text: PARA, lines: lines(120, 4) }], VIEW)?.block.text).toBe(PARA);
    expect(pickTopPassage([heading], VIEW)?.block.text).toBe("Chapter 5");
    expect(pickTopPassage([{ text: PARA, lines: lines(1000, 4) }], VIEW)).toBeNull();
  });

  test("the rect is the lines on screen cut to the view, from the first one shown", () => {
    const picked = pickTopPassage([{ text: PARA, lines: lines(44 - 2 * LINE, 6) }], VIEW);
    expect(picked?.firstShown).toBe(2);
    expect(picked?.rect).toEqual({ left: 100, top: 44, right: 800, bottom: 44 + 4 * LINE });
  });
});

describe("mergeLines", () => {
  test("boxes on one line join; the next line stays apart", () => {
    const merged = mergeLines([
      { left: 100, right: 300, top: 60, bottom: 84, onSheet: true },
      { left: 300, right: 360, top: 62, bottom: 84, onSheet: true },
      { left: 100, right: 700, top: 84, bottom: 108, onSheet: true },
    ]);
    expect(merged).toEqual([
      { left: 100, right: 360, top: 60, bottom: 84, onSheet: true },
      { left: 100, right: 700, top: 84, bottom: 108, onSheet: true },
    ]);
  });
});

// A PDF page with one run per line: `rows` are [x, y, width, chars].
function geometry(rows: [number, number, number, number][], h = 10): PdfPageGeometry {
  let char = 0;
  return {
    runs: rows.map(([x, y, width, chars]) => {
      const run = {
        rect: { x, y, width, height: h },
        charStart: char,
        glyphs: Array.from({ length: chars }, (_, i) => ({
          x: x + (i * width) / chars,
          y,
          width: width / chars,
          height: h,
          flags: 0,
        })),
      };
      char += chars;
      return run;
    }),
  } as unknown as PdfPageGeometry;
}

describe("pdfParagraphs", () => {
  test("a gap, an indented first line and a jump up to the next column each start a paragraph", () => {
    const geo = geometry([
      [72, 100, 400, 60], // heading-free first paragraph, line 1
      [72, 112, 400, 60], // line 2
      [72, 124, 200, 30], // short last line
      [90, 136, 382, 58], // indented: a new paragraph
      [72, 148, 400, 60],
      [72, 175, 400, 60], // after a gap
      [320, 100, 200, 30], // back up: the next column
    ]);
    const paras = pdfParagraphs(geo).map((p) => p.lines.length);
    expect(paras).toEqual([3, 2, 1, 1]);
    expect(pdfParagraphs(geo)[1].from).toBe(150);
  });
});

test("Newton PDF: the viewport picks different passages on the same page and the entire opening can be highlighted", async () => {
  const root = new URL("../../../", import.meta.url);
  const wasmBinary = readFileSync(new URL("node_modules/@embedpdf/pdfium/dist/pdfium.wasm", root));
  const engine = new PdfiumNative(await init({ wasmBinary }));
  const content = await Bun.file(new URL("src/demo/books/newton.pdf", root)).arrayBuffer();
  const doc = await engine.openDocumentBuffer({ id: "newton", content }).toPromise();
  const page = doc.pages[1];
  const paragraphs = pdfParagraphs(await engine.getPageGeometry(doc, page).toPromise());
  const texts = await engine.getTextSlices(doc, paragraphs.map(({ from, to }) => ({
    pageIndex: 1,
    charIndex: from,
    charCount: to - from + 1,
  }))).toPromise();
  const blocks = paragraphs.map((paragraph, i) => ({
    text: texts[i],
    lines: paragraph.lines.map((line) => ({ ...line, onSheet: true })),
  }));
  const paper = { left: 0, top: 0, right: 612, bottom: 792 };
  const viewAt = (top: number) => ({ ...paper, top, bottom: top + 400 });
  expect(foldSpace(pickTopPassage(blocks, viewAt(51))!.block.text)).toStartWith("the latter returned into that course");

  const quote = passageOpening(pickTopPassage(blocks, viewAt(170))!.block.text).replace(/…$/, "");
  expect(quote).toBe("I then proceeded to examin more critically, what might be effected by the difference of the incidence of Rays coming from divers parts of the Sun; and to that end, measured the");
  const [match] = await engine.searchInPage(doc, page, quote, 0).toPromise();
  expect(pdfQuoteInView(match.rects, paper, page.size.width, viewAt(170))).toBe(true);
  expect(pdfQuoteInView(match.rects, paper, page.size.width, viewAt(210))).toBe(false);
});
