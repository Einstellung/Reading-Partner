// The fixed paper (docs/64): its geometry, the zoom over it, the CSS the book
// may lay on it, the CFI arithmetic a page card resolves with, and the one
// migration a book ever goes through.

import { describe, expect, test } from "bun:test";
import {
  epubRangeCfi,
  parseEpubRangeCfi,
  rangeToCfi,
  resolvePoint,
  resolveRange,
  parseEpubCfi,
  compareLocal,
} from "../../../src/reading/epub/file/cfi";
import { cssUrls, rewriteCssUrls, sanitizeCss, sanitizeDeclarations } from "../../../src/workshop/bindery/css-sanitize";
import { remapEpubAnnotations } from "../../../src/reading/epub/migrate";
import {
  BODY_HEIGHT,
  BODY_WIDTH,
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_GEOMETRY,
  ZOOM_STEPS,
  atLockedZoom,
  columnOf,
  columnPosition,
  columnScrollTop,
  fitZoom,
  flipPosition,
  mountRange,
  openingEpubZoom,
  readStoredGeometry,
  sameGeometry,
  visibleColumnRange,
  zoomStepDown,
  zoomStepUp,
} from "../../../src/reading/epub/page-geometry";
import { blockNumberAt, characterRuler, paginate } from "../../../src/reading/epub/paginate";
import {
  createPaginationStore,
  parsePagination,
  paginationFile,
  storedVersionOf,
} from "../../../src/reading/epub/pagination-store";
import { parseEpub } from "../../../src/reading/epub/file/parse";
import { sanitize } from "../../../src/workshop/bindery/sanitize";
import { makeEpubSortIndex } from "../../../src/reading/epub/annotation";
import { createPageCard } from "../../../src/reading/epub/paged/page-card";
import { createPageResources, mountDocument } from "../../../src/reading/epub/page-mount";
import { PAGE_WASH_GROUP_STYLE, PAGE_WASH_STYLE } from "../../../src/reading/engine/page-wash";
import { buildEpub, prose } from "./fixture";

describe("the paper", () => {
  test("portrait-proportioned sheet at 816×1120, with the text block inside it", () => {
    expect(PAGE_GEOMETRY.width).toBe(816);
    expect(PAGE_GEOMETRY.height).toBe(1120);
    expect(PAGE_GEOMETRY.padX).toBe(48);
    expect(PAGE_GEOMETRY.padTop).toBe(80);
    expect(PAGE_GEOMETRY.padBottom).toBe(48);
    expect(BODY_WIDTH).toBe(PAGE_GEOMETRY.width - 2 * PAGE_GEOMETRY.padX);
    expect(BODY_HEIGHT).toBe(PAGE_GEOMETRY.height - PAGE_GEOMETRY.padTop - PAGE_GEOMETRY.padBottom);
    // The text block holds a whole number of lines, so no part-line gap sits at its foot.
    expect(BODY_HEIGHT / (PAGE_GEOMETRY.fontSize * PAGE_GEOMETRY.lineHeight)).toBeCloseTo(40, 6);
    expect(sameGeometry({ ...PAGE_GEOMETRY })).toBe(true);
    expect(sameGeometry({ ...PAGE_GEOMETRY, fontSize: 17 })).toBe(false);
    expect(sameGeometry(undefined)).toBe(false);
    // Older sheets (6x9 and US Letter) are not this one and trigger recutting.
    expect(sameGeometry({ ...PAGE_GEOMETRY, width: 576, height: 864 })).toBe(false);
    expect(sameGeometry({ ...PAGE_GEOMETRY, height: 1056, padTop: 56, padBottom: 56 })).toBe(false);
    expect(sameGeometry({ ...PAGE_GEOMETRY, padTop: 64, padBottom: 64 })).toBe(false);
  });

  test("a table from before the margins could differ names one padY for both", () => {
    const legacy = { width: 816, height: 1056, padX: 48, padY: 56, fontSize: 16, lineHeight: 1.55, fonts: "noto-serif-1" };
    expect(readStoredGeometry(legacy)).toEqual({
      width: 816,
      height: 1056,
      padX: 48,
      padTop: 56,
      padBottom: 56,
      fontSize: 16,
      lineHeight: 1.55,
      fonts: "noto-serif-1",
    });
    expect(sameGeometry(readStoredGeometry(legacy) ?? undefined)).toBe(false);
  });

  test("a sheet a table names is read back whether or not it is ours", () => {
    expect(readStoredGeometry({ ...PAGE_GEOMETRY, width: 576, height: 864 })).toEqual({
      ...PAGE_GEOMETRY,
      width: 576,
      height: 864,
    });
    expect(readStoredGeometry(undefined)).toBeNull();
    expect(readStoredGeometry({})).toBeNull();
    // Margins that leave no text block are not a sheet.
    expect(readStoredGeometry({ ...PAGE_GEOMETRY, width: 96 })).toBeNull();
  });

  test("a column is found from an x offset, forgiving a subpixel", () => {
    expect(columnOf(0)).toBe(0);
    expect(columnOf(BODY_WIDTH - 0.4)).toBe(1);
    expect(columnOf(BODY_WIDTH * 3 + 10)).toBe(3);
    expect(columnOf(-0.3)).toBe(0);
  });
});

describe("zoom", () => {
  test("the steps run in one direction and the buttons walk them", () => {
    expect([...ZOOM_STEPS]).toEqual([...ZOOM_STEPS].sort((a, b) => a - b));
    expect(zoomStepUp(1)).toBe(1.1);
    expect(zoomStepUp(1.05)).toBe(1.1);
    expect(zoomStepDown(1)).toBe(0.9);
    expect(zoomStepDown(0.95)).toBe(0.9);
    expect(zoomStepUp(MAX_ZOOM)).toBe(MAX_ZOOM);
    expect(zoomStepDown(MIN_ZOOM)).toBe(MIN_ZOOM);
  });

  test("the fits are the PDF side's rule over this page", () => {
    expect(fitZoom("fit-width", { clientWidth: 1632, clientHeight: 500 })).toBe(2);
    expect(fitZoom("fit-page", { clientWidth: 1632, clientHeight: PAGE_GEOMETRY.height })).toBe(1);
    expect(fitZoom("fit-page", { clientWidth: 408, clientHeight: 2000 })).toBe(0.5);
    expect(fitZoom("fit-width", { clientWidth: 0, clientHeight: 0 })).toBe(1);
  });

  test("a book opens at its saved zoom in the column and at fit-page in the flip", () => {
    expect(openingEpubZoom("vertical", 1.5)).toEqual({ kind: "scale", scale: 1.5 });
    expect(openingEpubZoom("vertical", "auto")).toEqual({ kind: "lock", lock: "fit-width" });
    expect(openingEpubZoom("vertical", undefined)).toEqual({ kind: "lock", lock: "fit-width" });
    expect(openingEpubZoom("paged", 1.5)).toEqual({ kind: "lock", lock: "fit-page" });
    expect(atLockedZoom({ kind: "lock", lock: "fit-width" }, "vertical")).toBe(true);
    expect(atLockedZoom({ kind: "lock", lock: "fit-width" }, "paged")).toBe(false);
    expect(atLockedZoom({ kind: "scale", scale: 1 }, "vertical")).toBe(false);
  });
});

describe("where the reader is on the desk", () => {
  test("the column's position round-trips through a scroll offset", () => {
    const at = columnPosition(columnScrollTop(3, 100, 1.5), 1.5, 10);
    expect(at.pageIndex).toBe(3);
    expect(at.pageY).toBeCloseTo(100, 6);
    expect(columnPosition(0, 1, 10)).toEqual({ pageIndex: 0, pageY: 0 });
    expect(columnPosition(1e9, 1, 10).pageIndex).toBe(9);
    expect(columnPosition(50, 1, 0)).toEqual({ pageIndex: 0, pageY: 0 });
  });

  test("a top edge in the gap between two sheets is on the lower one", () => {
    // Sheet i spans [i*pitch + gap/2, i*pitch + gap/2 + height): at scale 1
    // the gap under sheet 2 and over sheet 3 is [3*pitch - 4, 3*pitch + 4).
    const pitch = PAGE_GEOMETRY.height + 8;
    expect(columnPosition(3 * pitch - 4, 1, 10)).toEqual({ pageIndex: 3, pageY: 0 });
    expect(columnPosition(3 * pitch - 0.5, 1, 10)).toEqual({ pageIndex: 3, pageY: 0 });
    expect(columnPosition(3 * pitch - 4.5, 1, 10).pageIndex).toBe(2);
    expect(columnPosition(columnScrollTop(2, PAGE_GEOMETRY.height, 1), 1, 10)).toEqual({
      pageIndex: 2,
      pageY: PAGE_GEOMETRY.height,
    });
  });

  test("the flip rests on the nearest slot", () => {
    expect(flipPosition(0, 800, 5)).toBe(0);
    expect(flipPosition(1200, 800, 5)).toBe(2);
    expect(flipPosition(9999, 800, 5)).toBe(4);
  });

  test("the sheets mounted are the visible ones and a margin", () => {
    const visible = visibleColumnRange(0, 1200, 1, 20);
    expect(visible.first).toBe(0);
    expect(visible.last).toBe(1);
    expect(mountRange(visible.first, visible.last, 20, 1)).toEqual({ from: 0, to: 2 });
    expect(mountRange(18, 19, 20, 2)).toEqual({ from: 16, to: 19 });
    expect(visibleColumnRange(0, 1200, 1, 0)).toEqual({ first: 0, last: -1 });
  });
});

describe("the book's CSS", () => {
  const resolve = (raw: string) => (raw.startsWith("img/") || raw.endsWith(".ttf") ? raw : null);

  test("what reaches out is dropped and what stays is written back canonically", () => {
    const css = `
      @import url("http://evil/x.css");
      @charset "utf-8";
      /* a comment */
      p { color: red; behavior: url(x.htc); background: url("http://evil/a.png") }
      .fixed { position: fixed; top: 0 }
      .sticky { position: -webkit-sticky !important }
      .ok { margin: 0 auto; background: url(img/a.png) }
      .expr { width: expression(alert(1)); height: 1em }
      @media (max-width: 600px) { p { font-size: 90% } @page { margin: 0 } }
      @font-face { font-family: "X"; src: url(x.ttf) format("truetype") }
      @font-face { font-family: "Y"; src: url(http://evil/y.ttf) }
      @keyframes spin { from { transform: rotate(0) } }
    `;
    const out = sanitizeCss(css, { resolveUrl: resolve });
    expect(out).not.toContain("@import");
    expect(out).not.toContain("behavior");
    expect(out).not.toContain("evil");
    expect(out).not.toContain("expression");
    expect(out).not.toContain("@keyframes");
    expect(out).not.toContain("@page");
    expect(out).toContain("p { color: red }");
    expect(out).toContain(".fixed { position: relative; top: 0 }");
    expect(out).toContain(".sticky { position: relative !important }");
    expect(out).toContain('.ok { margin: 0 auto; background: url("img/a.png") }');
    expect(out).toContain(".expr { height: 1em }");
    expect(out).toContain("@media (max-width: 600px) { p { font-size: 90% } }");
    expect(out).toContain('@font-face { font-family: "X"; src: url("x.ttf") format("truetype") }');
    expect(out).not.toContain('"Y"');
    // Output is input: the second pass changes nothing.
    expect(sanitizeCss(out, { resolveUrl: resolve })).toBe(out);
    expect(cssUrls(out)).toEqual(["img/a.png", "x.ttf"]);
    expect(rewriteCssUrls(out, (t) => `blob:${t}`)).toContain('url("blob:img/a.png")');
  });

  test("a colour-scheme query does not follow the system appearance onto the page", () => {
    const css = `
      p { color: #222 }
      @media (prefers-color-scheme: dark) { p { color: #ddd } body { background: #000 } }
      @media (prefers-color-scheme: light) { p { color: #111 } }
      @media screen and (prefers-color-scheme: dark) { p { color: #eee } }
      @media screen { p { line-height: 1.5 } }
      @media (prefers-color-scheme: dark) { @supports (display: grid) { p { color: #ccc } } }
      @supports (display: grid) { @media (prefers-color-scheme: dark) { p { color: #bbb } } p { margin: 0 } }
    `;
    const out = sanitizeCss(css, { resolveUrl: resolve });
    expect(out).not.toContain("prefers-color-scheme");
    expect(out).not.toContain("#ddd");
    expect(out).not.toContain("#111");
    expect(out).not.toContain("#eee");
    expect(out).not.toContain("#ccc");
    expect(out).not.toContain("#bbb");
    expect(out).toContain("p { color: #222 }");
    expect(out).toContain("@media screen { p { line-height: 1.5 } }");
    expect(out).toContain("@supports (display: grid) { p { margin: 0 } }");
    expect(sanitizeCss(out, { resolveUrl: resolve })).toBe(out);
  });

  test("a font the book does not carry becomes the shipped faces", () => {
    const opts = { resolveUrl: resolve };
    expect(sanitizeDeclarations("font-family: Georgia, serif", opts)).toBe(
      'font-family: "Noto Serif", "Noto Serif CJK SC", serif',
    );
    expect(sanitizeDeclarations("font-family: 'Courier New', monospace", opts)).toBe(
      'font-family: monospace, "Noto Serif", "Noto Serif CJK SC", serif',
    );
    expect(sanitizeDeclarations("font-family: monospace", opts)).toBe("font-family: monospace");
    expect(sanitizeDeclarations("font-family: inherit", opts)).toBe("font-family: inherit");
    expect(sanitizeDeclarations("font: italic bold 12px/1.4 Georgia, serif", opts)).toBe("");
    expect(sanitizeDeclarations("font: bold 1.2em serif", opts)).toBe(
      'font: bold 1.2em "Noto Serif", "Noto Serif CJK SC", serif',
    );
    // A face the book embeds is the book's to use, with the shipped ones behind it.
    const sheet = `@font-face { font-family: "Fira"; src: url(x.ttf) } p { font-family: Fira, Georgia, serif }`;
    const out = sanitizeCss(sheet, opts);
    expect(out).toContain('p { font-family: "Fira", "Noto Serif", "Noto Serif CJK SC", serif }');
    expect(sanitizeCss(out, opts)).toBe(out);
  });

  test("a style attribute is a declaration list under the same rules", () => {
    expect(sanitizeDeclarations("text-align:center; position:fixed; x:javascript:1", { resolveUrl: () => null })).toBe(
      "text-align: center; position: relative",
    );
    expect(sanitizeDeclarations("background: url(a.png)", { resolveUrl: () => null })).toBe("");
  });

  test("the sanitized document keeps its stylesheet, its links and its style attributes", () => {
    const source = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head>
      <link rel="stylesheet" href="style.css"/><link rel="icon" href="http://x/i.png"/>
      <style>p { color: red } @import "x.css"; .a { position: fixed }</style>
      </head><body><p style="text-align: center; behavior: url(x)">hi</p></body></html>`;
    const once = sanitize(source, "OEBPS/c1.xhtml");
    expect(once).toContain('<link href="style.css" rel="stylesheet"/>');
    expect(once).not.toContain("icon");
    expect(once).toContain("<style>p { color: red }\n.a { position: relative }</style>");
    expect(once).toContain('<p style="text-align: center">hi</p>');
    expect(sanitize(once, "OEBPS/c1.xhtml")).toBe(once);
  });
});

describe("CFI arithmetic on a card's tree", () => {
  const book = parseEpub(
    buildEpub({ docs: [{ name: "c1.xhtml", body: `<p id="a">Hello <b>bold</b> world</p><p id="b">Second</p>` }] }),
  );
  const doc = book.docs[0];
  const root = doc.doc.documentElement;

  test("a point resolves to the node and offset it names, through adjacent text", () => {
    const p = parseEpubCfi("epubcfi(/6/2[c0]!/4/2/1:3)")!;
    const at = resolvePoint(root, p)!;
    expect(at.node.nodeType).toBe(3);
    expect((at.node as Text).data.slice(at.offset)).toBe("lo ");
    const after = resolvePoint(root, parseEpubCfi("epubcfi(/6/2[c0]!/4/2/3:1)")!)!;
    expect((after.node as Text).data).toBe(" world");
    expect(after.offset).toBe(1);
    expect(resolvePoint(root, parseEpubCfi("epubcfi(/6/2[c0]!/4/2/9:0)")!)).toBeNull();
    expect(resolvePoint(root, parseEpubCfi("epubcfi(/6/2[c0]!/4/40)")!)).toBeNull();
  });

  test("a range round-trips through its CFI, with the common parent factored out", () => {
    const a = root.querySelector("#a")!;
    const b = root.querySelector("#b")!;
    const range = doc.doc.createRange();
    range.setStart(a.firstChild!, 2);
    range.setEnd(b.firstChild!, 3);
    const cfi = rangeToCfi(range, 0, "c0")!;
    expect(cfi).toBe("epubcfi(/6/2[c0]!/4,/2/1:2,/4/1:3)");
    const parsed = parseEpubRangeCfi(cfi)!;
    expect(parsed.start).toEqual({ steps: [4, 2, 1], offset: 2 });
    const back = resolveRange(root, parsed)!;
    expect(back.toString()).toBe("llo bold worldSec");
    expect(epubRangeCfi(0, "c0", "/4/2/1:0", "/4/2/1:5")).toBe("epubcfi(/6/2[c0]!/4/2,/1:0,/1:5)");
  });

  test("document order of two local positions", () => {
    const at = (s: string) => parseEpubCfi(`epubcfi(/6/2!${s})`)!;
    expect(compareLocal(at("/4/2/1:3"), at("/4/2/1:5"))).toBeLessThan(0);
    expect(compareLocal(at("/4/2"), at("/4/2/1:5"))).toBeLessThan(0);
    expect(compareLocal(at("/4/4"), at("/4/2/3:0"))).toBeGreaterThan(0);
    expect(compareLocal(at("/4/2/1:5"), at("/4/2/1:5"))).toBe(0);
  });
});

describe("a ruler over a cloned tree", () => {
  test("its points are counted on the parsed document, not on the clone", async () => {
    const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(12, 300) }] }));
    const own = await paginate(book, characterRuler(500));
    // The same cuts, but every node handed back is the clone's, as the webview's ruler does.
    const cloned = await paginate(book, async (doc) => {
      const holder = doc.doc.createElement("div");
      holder.append(doc.doc.documentElement.cloneNode(true));
      const points = await characterRuler(500)(doc);
      const paras = Array.from(holder.querySelectorAll("p"));
      return points.map((p) => {
        const i = Array.from(doc.doc.querySelectorAll("p")).findIndex((q) => q.contains(p.node));
        return { node: paras[i].firstChild!, offset: p.offset };
      });
    });
    expect(cloned.blocks.map((b) => [b.charOffset, b.cfi])).toEqual(own.blocks.map((b) => [b.charOffset, b.cfi]));
    expect(cloned.blocks.length).toBeGreaterThan(3);
    expect(cloned.blocks[2].charOffset).toBeGreaterThan(cloned.blocks[1].charOffset);
  });
});

describe("the one migration", () => {
  test("a version-1 table reads as absent, and its version is still known", () => {
    const v1 = { version: 1, kind: "epub", source: "synthetic", blockChars: 1800, spineCount: 1, blocks: [{}] };
    expect(parsePagination(v1)).toBeNull();
    expect(storedVersionOf(v1)).toBe(1);
    expect(storedVersionOf(null)).toBeNull();
  });

  test("a version-2 table without our geometry reads as absent too", async () => {
    const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(3) }] }));
    const table = await paginate(book, characterRuler(500));
    expect(parsePagination(JSON.parse(JSON.stringify(table)))).not.toBeNull();
    expect(parsePagination({ ...table, geometry: { ...table.geometry, fonts: "other" } })).toBeNull();
  });

  test("a table cut on another sheet is not in force, and is what the marks move off", async () => {
    const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(3) }] }));
    const table = await paginate(book, characterRuler(500));
    const onOldPaper = { ...table, geometry: { ...table.geometry, width: 576, height: 864 } };
    const files = new Map<string, string>([[paginationFile("b"), JSON.stringify(onOldPaper)]]);
    const store = createPaginationStore({
      read: async (file) => files.get(file) ?? null,
      write: async (file, contents) => void files.set(file, contents),
      onError: () => undefined,
    });

    const stored = await store.read("b");
    expect(stored.pagination).toBeNull();
    expect(stored.storedVersion).toBe(2);
    expect(stored.outdated?.geometry.width).toBe(576);

    // The book is cut again, and that cut is written over the old table.
    expect(await store.put("b", table)).toEqual(table);
    expect((await store.read("b")).pagination?.geometry.width).toBe(816);
    expect((await store.read("b")).outdated).toBeNull();

    // A version-1 table names no pages a mark could be moved off.
    files.set(paginationFile("b"), JSON.stringify({ version: 1, kind: "epub", blocks: [{}] }));
    expect((await store.read("b")).outdated).toBeNull();
  });

  test("ink lands on the page its old page began on, scaled between the blocks", async () => {
    const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(20, 300) }] }));
    // The old sheet cut longer pages; the new one cuts shorter ones.
    const before = await paginate(book, characterRuler(900));
    const previous = { ...before, geometry: { ...before.geometry, width: 576, height: 864, padX: 48, padTop: 56, padBottom: 56 } };
    const table = await paginate(book, characterRuler(400));
    expect(previous.blocks.length).toBeGreaterThan(2);

    const was = previous.blocks[2];
    const ink = {
      id: "i1",
      type: "ink",
      pageLabel: "3",
      sortIndex: makeEpubSortIndex(0, was.charOffset),
      position: { pageIndex: 2, paths: [[48, 56, 528, 808]], width: 2 },
    };
    const out = remapEpubAnnotations([ink], book, table, previous);
    expect(out.changed).toBe(true);
    const moved = out.annotations[0] as typeof ink;

    // The page the old page's first character is on in the new table.
    const expected = blockNumberAt(table, 0, was.charOffset) - 1;
    expect(moved.position.pageIndex).toBe(expected);
    expect(expected).toBeGreaterThan(2);
    expect(moved.pageLabel).toBe(String(expected + 1));
    // The stroke sorts where it was drawn, not at the new page's own start.
    expect(moved.sortIndex).toBe(makeEpubSortIndex(0, was.charOffset));
    // The old text block's two corners are the new one's two corners.
    expect(moved.position.paths).toEqual([
      [
        PAGE_GEOMETRY.padX,
        PAGE_GEOMETRY.padTop,
        PAGE_GEOMETRY.width - PAGE_GEOMETRY.padX,
        PAGE_GEOMETRY.height - PAGE_GEOMETRY.padBottom,
      ],
    ]);
    // Without the old table there is nothing to move ink by.
    expect(remapEpubAnnotations([ink], book, table).changed).toBe(false);
  });

  test("marks keep their CFI and get the new table's page numbers", async () => {
    const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(20, 300) }] }));
    const table = await paginate(book, characterRuler(400));
    expect(table.blocks.length).toBeGreaterThan(3);
    const late = table.blocks[3];
    const mark = {
      id: "m1",
      type: "highlight",
      position: { type: "FragmentSelector", conformsTo: "x", value: late.cfi, pageIndex: 0 },
      pageLabel: "1",
      sortIndex: "00000|0000000",
    };
    const pdfMark = { id: "m2", type: "highlight", position: { pageIndex: 4, rects: [] } };
    const out = remapEpubAnnotations([mark, pdfMark], book, table);
    expect(out.changed).toBe(true);
    const moved = out.annotations[0] as typeof mark;
    expect(moved.position.pageIndex).toBe(3);
    expect(moved.position.value).toBe(late.cfi);
    expect(moved.pageLabel).toBe("4");
    expect(moved.sortIndex).toBe(makeEpubSortIndex(0, late.charOffset));
    expect(out.annotations[1]).toBe(pdfMark);
    // Already right: nothing to write.
    expect(remapEpubAnnotations(out.annotations, book, table).changed).toBe(false);
  });
});

// --- the sheet's layers ------------------------------------------------------
//
// The paper tint is a multiply, so what it reaches is decided by which layers
// share a blend group (docs/52, engine/page-wash.ts). jsdom lays nothing out and
// blends nothing, but it builds the tree and keeps the inline styles, and the
// tree is the whole of the rule: sheet and book inside the group, marks and the
// quote band outside it.

// A card's shadow root with a document on it. The tree is mounted the way
// show() mounts it; the step show() takes afterwards — locating the page's
// column — measures client rects, which jsdom's Range does not have.
function mountedShadow(): ShadowRoot {
  const book = parseEpub(buildEpub({ docs: [{ name: "c1.xhtml", body: prose(6, 300) }] }));
  const owner = new DOMParser().parseFromString(
    "<!doctype html><html><body></body></html>",
    "text/html",
  );
  const resources = createPageResources(book.zip);
  const card = createPageCard(owner, resources);
  mountDocument(card.shadow, book.docs[0], resources);
  return card.shadow;
}

describe("the paper tint on a sheet", () => {
  test("the book is inside the blend group and the marks are outside it", () => {
    const shadow = mountedShadow();
    const children = Array.from(shadow.children);
    expect(children.map((c) => c.tagName.toLowerCase())).toEqual(["style", "div", "div"]);
    const paper = children[1] as HTMLElement;
    const overlay = children[2] as HTMLElement;
    expect(paper.className).toBe("rp-paper");
    expect(overlay.className).toBe("rp-overlay");

    // Inside the group: the sheet's text block, then the tint over it.
    expect(Array.from(paper.children).map((c) => c.className)).toEqual(["rp-clip", "rp-wash"]);

    // Outside it: the marks and the quote band hang on the overlay, which the
    // group does not contain, so their yellow and purple are never multiplied.
    expect(paper.contains(overlay)).toBe(false);
    expect(overlay.previousElementSibling).toBe(paper);
  });

  test("the group isolates, and the tint is the one the PDF pages use", () => {
    const shadow = mountedShadow();
    const paper = shadow.querySelector<HTMLElement>(".rp-paper")!;
    const wash = shadow.querySelector<HTMLElement>(".rp-wash")!;

    // Without this the blend would climb to whatever ancestor makes a stacking
    // context and take the marks with it.
    expect(paper.style.isolation).toBe(PAGE_WASH_GROUP_STYLE.isolation as string);
    expect(paper.style.position).toBe("absolute");

    // One tint, spelled once: these are the PDF reader's own constants.
    expect(wash.style.mixBlendMode).toBe(PAGE_WASH_STYLE.mixBlendMode as string);
    expect(wash.style.backgroundColor).toBe(PAGE_WASH_STYLE.backgroundColor as string);
    expect(wash.style.pointerEvents).toBe("none");

    // The group's own pointer-events is not the PDF's: a PDF group holds a
    // raster nothing is read out of, this one holds the book's text and the pen
    // resolves a caret by hit-testing into it (caret.ts).
    expect(paper.style.pointerEvents).toBe("");
  });
});
