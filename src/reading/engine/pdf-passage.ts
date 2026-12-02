// A PDF page's paragraphs for ViewInstance.topPassage, out of PDFium's text
// geometry: the runs joined into lines, the lines into paragraphs. The page
// has no paragraph structure of its own, so a paragraph ends where the text
// leaves a gap, goes back up (the next column), changes size (a heading), or
// starts its next line indented. Which paragraph is being read is
// top-passage.ts.

import type { PdfPageGeometry, Rect } from "@embedpdf/models";
import { lineBands } from "./finger-select";
import type { Box } from "./top-passage";

/** A line in page space, top-left origin, and the characters it holds. */
export interface PdfLine {
  left: number;
  top: number;
  right: number;
  bottom: number;
  from: number;
  to: number;
}

export interface PdfParagraph {
  /** First and last character index on the page, inclusive. */
  from: number;
  to: number;
  lines: PdfLine[];
}

const height = (l: PdfLine) => l.bottom - l.top;

/** The page's runs joined into lines, in PDFium's order. */
export function pdfLines(geo: PdfPageGeometry): PdfLine[] {
  const bands = lineBands(geo);
  const out: PdfLine[] = [];
  geo.runs.forEach((run, r) => {
    const band = bands[r];
    if (!band || run.glyphs.length === 0) return;
    const line: PdfLine = {
      left: run.rect.x,
      top: band.top,
      right: run.rect.x + run.rect.width,
      bottom: band.bottom,
      from: run.charStart,
      to: run.charStart + run.glyphs.length - 1,
    };
    const last = out[out.length - 1];
    if (last) {
      const shared = Math.min(last.bottom, line.bottom) - Math.max(last.top, line.top);
      const h = Math.min(height(last), height(line));
      const gap = line.left - last.right;
      if (shared > h / 2 && gap > -h && gap < 2 * Math.max(height(last), height(line))) {
        last.left = Math.min(last.left, line.left);
        last.right = Math.max(last.right, line.right);
        last.top = Math.min(last.top, line.top);
        last.bottom = Math.max(last.bottom, line.bottom);
        last.to = line.to;
        return;
      }
    }
    out.push(line);
  });
  return out;
}

/** Whether `next` starts a new paragraph after `prev` (the last line of `para`). */
function breaksBefore(para: PdfLine[], next: PdfLine, usual: number): boolean {
  const prev = para[para.length - 1];
  const h = Math.max(usual, 1);
  if (next.top - prev.bottom > 0.6 * h) return true; // a gap
  if (next.top < prev.top - 0.5 * h) return true; // back up: the next column
  if (Math.abs(height(next) - height(prev)) > 0.35 * Math.max(height(next), height(prev))) return true; // a size change
  // The next line indented past the paragraph's own left edge, after a line
  // that was not the paragraph's (indented) first.
  const left = Math.min(...para.map((l) => l.left));
  if (para.length > 1 && next.left - left > 0.8 * h && next.left - prev.left > 0.8 * h) return true;
  return false;
}

export function pdfParagraphs(geo: PdfPageGeometry): PdfParagraph[] {
  const lines = pdfLines(geo);
  const heights = lines.map(height).sort((a, b) => a - b);
  const usual = heights.length ? heights[Math.floor(heights.length / 2)] : 0;
  const out: PdfParagraph[] = [];
  let cur: PdfLine[] = [];
  const flush = () => {
    if (cur.length) out.push({ from: cur[0].from, to: cur[cur.length - 1].to, lines: cur });
    cur = [];
  };
  for (const line of lines) {
    if (cur.length && breaksBefore(cur, line, usual)) flush();
    cur.push(line);
  }
  flush();
  return out;
}

/** A quote click can keep the reading position when all its text is visible. */
export function pdfQuoteInView(rects: readonly Rect[], page: Box, width: number, view: Box): boolean {
  const scale = (page.right - page.left) / width;
  return rects.every(({ origin, size }) => {
    const left = page.left + origin.x * scale;
    const top = page.top + origin.y * scale;
    return left >= view.left && top >= view.top &&
      left + size.width * scale <= view.right && top + size.height * scale <= view.bottom;
  });
}
