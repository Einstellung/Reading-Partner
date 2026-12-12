import type { Box } from "./top-passage";
import type { PdfParagraph } from "./pdf-passage";

export interface PdfFocusLine {
  box: Box;
  text: string;
}

// PDFium reads asynchronously. Prefetch the visible pages and keep a short
// cache; a new scroll position replaces queued pages before they start.
export function pdfFocusCache<T>(load: (page: number) => Promise<T>) {
  const pages = new Map<number, T>();
  let requested: number[] = [];
  let pending = false;

  function next(): void {
    if (pending) return;
    const page = requested.find((index) => !pages.has(index));
    if (page === undefined) return;
    pending = true;
    void load(page)
      .then((value) => {
        pages.set(page, value);
        if (pages.size > 8) {
          const oldest = pages.keys().next();
          if (!oldest.done) pages.delete(oldest.value);
        }
      })
      .catch(() => {
        requested = requested.filter((index) => index !== page);
      })
      .finally(() => {
        pending = false;
        next();
      });
  }

  return {
    get: (page: number) => pages.get(page),
    prepare(wanted: number[]) {
      requested = wanted.slice(0, 4);
      next();
    },
  };
}

export function pdfFocusSlices(paragraphs: PdfParagraph[], pageIndex: number) {
  return paragraphs.flatMap((p) =>
    p.lines.map((line) => ({ pageIndex, charIndex: line.from, charCount: line.to - line.from + 1 })),
  );
}

export function pdfFocusLines(paragraphs: PdfParagraph[], texts: string[]): PdfFocusLine[][] {
  let index = 0;
  return paragraphs.map((p) => p.lines.map((line) => ({ box: line, text: texts[index++] ?? "" })));
}

export function visiblePdfExcerpts(lines: PdfFocusLine[][], page: Box, scale: number, view: Box): string[] {
  return lines.map((paragraph) => paragraph
    .filter(({ box }) => {
      const left = page.left + box.left * scale;
      const right = page.left + box.right * scale;
      const top = page.top + box.top * scale;
      const bottom = page.top + box.bottom * scale;
      return left >= view.left - 0.5 && right <= view.right + 0.5 &&
        top >= view.top - 0.5 && bottom <= view.bottom + 0.5;
    })
    .map(({ text }) => text.trim())
    .filter(Boolean)
    .join(" "),
  ).filter(Boolean);
}
