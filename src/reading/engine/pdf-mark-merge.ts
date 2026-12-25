// Pure overlap merge and duplicate detection for PDF highlights.
// Coordinates use Reading-Partner's stored PDF bottom-left schema:
//   rect = [left, yBottom, right, yTop] where right > left and yTop > yBottom.

import type { Annotation } from "../../platform/app/reader-contract";

export type PdfMergeResult =
  | { kind: "fresh" }
  | { kind: "contained"; existingId: string }
  | { kind: "merged"; annotation: Annotation; replaceIds: string[] };

type PdfRect = [number, number, number, number];

const X_TOL = 2;
const MIN_V_OVERLAP_RATIO = 0.4;
const MIN_TEXT_STITCH_OVERLAP = 2;

function validRectsOf(ann: Annotation): { pageIndex: number; rects: PdfRect[] } | null {
  const pos = ann.position as { pageIndex?: unknown; rects?: unknown } | undefined;
  if (!pos || typeof pos.pageIndex !== "number" || !Number.isInteger(pos.pageIndex) || pos.pageIndex < 0) {
    return null;
  }
  if (!Array.isArray(pos.rects) || pos.rects.length === 0) return null;
  const rects: PdfRect[] = [];
  for (const r of pos.rects) {
    if (!Array.isArray(r) || r.length < 4) return null;
    const [l, yb, ri, yt] = r as number[];
    if (
      typeof l !== "number" ||
      typeof yb !== "number" ||
      typeof ri !== "number" ||
      typeof yt !== "number" ||
      !(ri > l && yt > yb)
    ) {
      return null;
    }
    rects.push([l, yb, ri, yt]);
  }
  return { pageIndex: pos.pageIndex, rects };
}

function sameLine(a: PdfRect, b: PdfRect): boolean {
  const vOverlap = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  const minH = Math.min(a[3] - a[1], b[3] - b[1]);
  return minH > 0 && vOverlap >= MIN_V_OVERLAP_RATIO * minH;
}

function rectsOverlap(a: PdfRect, b: PdfRect): boolean {
  return sameLine(a, b) && Math.min(a[2], b[2]) >= Math.max(a[0], b[0]) - X_TOL;
}

function rectCoveredBy(r: PdfRect, cover: PdfRect): boolean {
  return sameLine(r, cover) && cover[0] - X_TOL <= r[0] && r[2] <= cover[2] + X_TOL;
}

function isContained(innerRects: readonly PdfRect[], outerRects: readonly PdfRect[]): boolean {
  return innerRects.every((r) => outerRects.some((o) => rectCoveredBy(r, o)));
}

function firstRectOf(rects: readonly PdfRect[]): PdfRect {
  return [...rects].sort((a, b) => b[3] - a[3] || a[0] - b[0])[0];
}

function mergeRects(rects: readonly PdfRect[]): PdfRect[] {
  const lines: { band: PdfRect; items: PdfRect[] }[] = [];
  for (const rect of [...rects].sort((a, b) => b[3] - a[3] || a[0] - b[0])) {
    const line = lines.find((ln) => sameLine(ln.band, rect));
    if (line) {
      line.items.push(rect);
      line.band = [
        Math.min(line.band[0], rect[0]),
        Math.min(line.band[1], rect[1]),
        Math.max(line.band[2], rect[2]),
        Math.max(line.band[3], rect[3]),
      ];
    } else {
      lines.push({ band: [...rect], items: [[...rect]] });
    }
  }
  const merged: PdfRect[] = [];
  for (const line of lines) {
    const sorted = [...line.items].sort((a, b) => a[0] - b[0] || b[3] - a[3]);
    let cur: PdfRect = [...sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      const next = sorted[i];
      if (next[0] <= cur[2] + X_TOL) {
        cur = [Math.min(cur[0], next[0]), Math.min(cur[1], next[1]), Math.max(cur[2], next[2]), Math.max(cur[3], next[3])];
      } else {
        merged.push(cur);
        cur = [...next];
      }
    }
    merged.push(cur);
  }
  merged.sort((a, b) => b[3] - a[3] || a[0] - b[0]);
  return merged;
}

function stitchText(acc: string, next: string): string {
  if (!acc) return next;
  if (!next || acc.includes(next)) return acc;
  if (next.includes(acc)) return next;
  const maxOverlap = Math.min(acc.length, next.length);
  for (let len = maxOverlap; len >= MIN_TEXT_STITCH_OVERLAP; len--) {
    if (acc.endsWith(next.slice(0, len))) {
      return acc + next.slice(len);
    }
  }
  return `${acc} ${next}`;
}

export function mergePdfHighlight(incoming: Annotation, existing: Iterable<Annotation>): PdfMergeResult {
  if (incoming.type !== "highlight" || incoming.aiThreadId) return { kind: "fresh" };
  const inGeo = validRectsOf(incoming);
  if (!inGeo) return { kind: "fresh" };

  const candidates: { ann: Annotation; rects: PdfRect[] }[] = [];
  for (const ann of existing) {
    if (ann.id === incoming.id || ann.type !== "highlight" || ann.aiThreadId) continue;
    const geo = validRectsOf(ann);
    if (!geo || geo.pageIndex !== inGeo.pageIndex) continue;
    candidates.push({ ann, rects: geo.rects });
  }
  if (candidates.length === 0) return { kind: "fresh" };

  for (const c of candidates) {
    if (isContained(inGeo.rects, c.rects)) {
      return { kind: "contained", existingId: c.ann.id };
    }
  }

  const poolRects: PdfRect[] = [...inGeo.rects];
  const hitIds = new Set<string>();
  const hits: { ann: Annotation; rects: PdfRect[] }[] = [];
  let expanded = false;
  do {
    expanded = false;
    for (const c of candidates) {
      if (hitIds.has(c.ann.id)) continue;
      if (c.rects.some((r) => poolRects.some((p) => rectsOverlap(r, p)))) {
        hitIds.add(c.ann.id);
        hits.push(c);
        poolRects.push(...c.rects);
        expanded = true;
      }
    }
  } while (expanded);

  if (hits.length === 0) return { kind: "fresh" };

  const mergedRects = mergeRects(poolRects);
  const contributors = [...hits, { ann: incoming, rects: inGeo.rects }].sort((a, b) => {
    const fa = firstRectOf(a.rects);
    const fb = firstRectOf(b.rects);
    return fb[3] - fa[3] || fa[0] - fb[0];
  });

  let mergedText = "";
  for (const c of contributors) {
    const raw = typeof c.ann.text === "string" ? c.ann.text.trim() : "";
    if (raw) mergedText = stitchText(mergedText, raw);
  }

  const comments: string[] = [];
  const seenComments = new Set<string>();
  for (const c of contributors) {
    const raw = typeof c.ann.comment === "string" ? c.ann.comment.trim() : "";
    if (raw && !seenComments.has(raw)) {
      seenComments.add(raw);
      comments.push(raw);
    }
  }
  const mergedComment = comments.join("\n\n");

  let earliestSortIndex = "";
  for (const c of contributors) {
    const key = typeof c.ann.sortIndex === "string" ? c.ann.sortIndex : "";
    if (key && (!earliestSortIndex || key < earliestSortIndex)) {
      earliestSortIndex = key;
    }
  }

  const annotation: Annotation = {
    ...incoming,
    position: {
      ...(incoming.position as Record<string, unknown>),
      rects: mergedRects,
    },
    ...(mergedText ? { text: mergedText } : {}),
    ...(mergedComment ? { comment: mergedComment } : {}),
    ...(earliestSortIndex ? { sortIndex: earliestSortIndex } : {}),
  };

  return {
    kind: "merged",
    annotation,
    replaceIds: hits.map((h) => h.ann.id),
  };
}
