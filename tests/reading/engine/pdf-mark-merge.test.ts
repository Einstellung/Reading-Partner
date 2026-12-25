import { expect, test } from "bun:test";
import type { Annotation } from "../../../src/platform/app/reader-contract";
import { mergePdfHighlight } from "../../../src/reading/engine/pdf-mark-merge";

function pdfHighlight(
  id: string,
  pageIndex: number,
  rects: number[][],
  extra: Partial<Annotation> = {},
): Annotation {
  return {
    id,
    type: "highlight",
    color: "#ffd400",
    position: { pageIndex, rects },
    ...extra,
  };
}

test("non-overlapping highlight on the same page stays fresh", () => {
  const existing = [pdfHighlight("a", 0, [[10, 700, 100, 714]], { text: "first sentence" })];
  const incoming = pdfHighlight("b", 0, [[10, 660, 100, 674]], { text: "later sentence" });
  expect(mergePdfHighlight(incoming, existing)).toEqual({ kind: "fresh" });
});

test("highlight on another page stays fresh", () => {
  const existing = [pdfHighlight("a", 0, [[10, 700, 100, 714]], { text: "page one" })];
  const incoming = pdfHighlight("b", 1, [[10, 700, 100, 714]], { text: "page two" });
  expect(mergePdfHighlight(incoming, existing)).toEqual({ kind: "fresh" });
});

test("exact duplicate or strictly contained highlight returns contained", () => {
  const existing = [pdfHighlight("a", 0, [[10, 700, 120, 714]], { text: "whole sentence here" })];
  const exact = pdfHighlight("b", 0, [[10, 700, 120, 714]], { text: "whole sentence here" });
  const inner = pdfHighlight("c", 0, [[30, 700, 80, 714]], { text: "sentence" });
  expect(mergePdfHighlight(exact, existing)).toEqual({ kind: "contained", existingId: "a" });
  expect(mergePdfHighlight(inner, existing)).toEqual({ kind: "contained", existingId: "a" });
});

test("same-line partial overlap merges rects, stitches text, preserves comment and earliest sortIndex", () => {
  const existing = [
    pdfHighlight("a", 0, [[10, 700, 90, 714]], {
      text: "attention heads are",
      comment: "key idea",
      sortIndex: "00000|000078|00010",
    }),
  ];
  const incoming = pdfHighlight("b", 0, [[60, 700, 150, 714]], {
    text: "heads are three matrices",
    sortIndex: "00000|000078|00060",
  });
  const res = mergePdfHighlight(incoming, existing);
  expect(res.kind).toBe("merged");
  if (res.kind !== "merged") return;
  expect(res.replaceIds).toEqual(["a"]);
  expect(res.annotation.position).toEqual({ pageIndex: 0, rects: [[10, 700, 150, 714]] });
  expect(res.annotation.text).toBe("attention heads are three matrices");
  expect(res.annotation.comment).toBe("key idea");
  expect(res.annotation.sortIndex).toBe("00000|000078|00010");
});

test("bridging two separate highlights merges all three into one and joins unique comments", () => {
  const existing = [
    pdfHighlight("a", 0, [[10, 700, 60, 714]], { text: "alpha beta", comment: "note one" }),
    pdfHighlight("b", 0, [[100, 700, 160, 714]], { text: "gamma delta", comment: "note two" }),
  ];
  const bridge = pdfHighlight("c", 0, [[55, 700, 105, 714]], { text: "beta gamma", comment: "note one" });
  const res = mergePdfHighlight(bridge, existing);
  expect(res.kind).toBe("merged");
  if (res.kind !== "merged") return;
  expect(res.replaceIds.sort()).toEqual(["a", "b"]);
  expect(res.annotation.position).toEqual({ pageIndex: 0, rects: [[10, 700, 160, 714]] });
  expect(res.annotation.comment).toBe("note one\n\nnote two");
});

test("multi-line overlap merges only overlapping lines and keeps line order top-to-bottom", () => {
  const existing = [
    pdfHighlight("a", 0, [[10, 720, 100, 734], [10, 700, 60, 714]], { text: "line one start" }),
  ];
  const incoming = pdfHighlight("b", 0, [[50, 700, 120, 714], [10, 680, 90, 694]], { text: "start line two" });
  const res = mergePdfHighlight(incoming, existing);
  expect(res.kind).toBe("merged");
  if (res.kind !== "merged") return;
  expect(res.annotation.position).toEqual({
    pageIndex: 0,
    rects: [
      [10, 720, 100, 734],
      [10, 700, 120, 714],
      [10, 680, 90, 694],
    ],
  });
});

test("underlines, AI-thread marks, and EPUB marks without position.rects are never merged", () => {
  const existing: Annotation[] = [
    pdfHighlight("u1", 0, [[10, 700, 100, 714]], { type: "underline" }),
    pdfHighlight("ai1", 0, [[10, 700, 100, 714]], { aiThreadId: "thread-1" }),
    { id: "epub1", type: "highlight", position: { pageIndex: 0, type: "epub-cfi", value: "epubcfi(/6/2)" } },
  ];
  const incoming = pdfHighlight("b", 0, [[10, 700, 100, 714]]);
  expect(mergePdfHighlight(incoming, existing)).toEqual({ kind: "fresh" });
  expect(mergePdfHighlight({ ...incoming, type: "underline" }, [pdfHighlight("h1", 0, [[10, 700, 100, 714]])])).toEqual({
    kind: "fresh",
  });
  expect(mergePdfHighlight({ ...incoming, aiThreadId: "t2" }, [pdfHighlight("h1", 0, [[10, 700, 100, 714]])])).toEqual({
    kind: "fresh",
  });
});
