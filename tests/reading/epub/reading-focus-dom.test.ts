import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { visibleBookExcerpts } from "../../../src/reading/epub/reading-focus-dom";

test("EPUB focus reads the actual column and excludes hidden and editable text", () => {
  const dom = new JSDOM(`<body>
    <p id="split">seenhere andoffscreen</p>
    <p id="formula">E = mc²</p>
    <p id="other">Different page</p>
    <p hidden>Hidden paragraph</p>
    <p style="opacity: 0">Transparent paragraph</p>
    <p aria-hidden="true">Hidden from the reader</p>
    <textarea>Draft</textarea>
    <p contenteditable>Notes</p>
  </body>`);
  const { document, DOMRect } = dom.window;
  // JSDOM supplies the actual tree and CSS state. Supply the text run geometry
  // a multicolumn reader uses in the webview.
  Object.defineProperty(dom.window.Range.prototype, "getClientRects", {
    value(this: Range) {
      const el = this.startContainer.parentElement;
      if (el?.id === "split") {
        const rects = [];
        if (this.startOffset < 8) rects.push(new DOMRect(10, 10, 55, 12));
        if (this.endOffset > 8) rects.push(new DOMRect(110, 10, 55, 12));
        return rects;
      }
      return [new DOMRect(el?.id === "other" ? 110 : 10, 35, 55, 12)];
    },
  });
  try {
    expect(visibleBookExcerpts(document.documentElement, { left: 0, right: 100, top: 0, bottom: 100 }))
      .toEqual(["seenhere", "E = mc²"]);
  } finally {
    dom.window.close();
  }
});
