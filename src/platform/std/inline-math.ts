// TeX math spans in a line of plain text: `$…$`, `$$…$$`, `\(…\)` and `\[…\]`. A cover
// is a line cut out of a markdown reply (platform/std/markdown-plain.ts), and
// the math in it stays as the model wrote it; this finds where it is, so a cut
// does not land inside a formula and a cover can draw it. Pure, imports nothing.
//
// Single dollars follow pandoc: the opening `$` has a non-space after it, the
// closing one a non-space before it and no digit after it. The first `$` after
// an opening one decides: when it cannot close, the opening `$` is just a
// dollar sign ("costs $5 and $10"). A backslash escapes the character after it,
// so `\$` never opens or closes. Nothing closed is no span.

export interface MathSpan {
  /** Index of the opening delimiter. */
  start: number;
  /** Index just past the closing delimiter. */
  end: number;
  /** The TeX between the delimiters. */
  tex: string;
  /** Written as display math (`$$…$$`). */
  display: boolean;
}

export type MathPiece =
  | { kind: "text"; text: string }
  | { kind: "math"; tex: string; display: boolean; raw: string };

/** The closed math spans in `text`, in order and not overlapping. */
export function mathSpans(text: string): MathSpan[] {
  const spans: MathSpan[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") {
      if (text[i + 1] === "(" || text[i + 1] === "[") {
        const display = text[i + 1] === "[";
        const close = findClose(text, i + 2, display ? "\\]" : "\\)");
        if (close !== -1 && text.slice(i + 2, close).trim() !== "") {
          spans.push({ start: i, end: close + 2, tex: text.slice(i + 2, close), display });
          i = close + 2;
          continue;
        }
      }
      i += 2;
      continue;
    }
    if (c !== "$") {
      i += 1;
      continue;
    }
    if (text[i + 1] === "$") {
      const close = findClose(text, i + 2, "$$");
      if (close !== -1 && text.slice(i + 2, close).trim() !== "") {
        spans.push({ start: i, end: close + 2, tex: text.slice(i + 2, close), display: true });
        i = close + 2;
      } else {
        i += 2;
      }
      continue;
    }
    const close = /\S/.test(text[i + 1] ?? "") ? findClose(text, i + 1, "$") : -1;
    if (close !== -1 && /\S/.test(text[close - 1]) && !/\d/.test(text[close + 1] ?? "")) {
      spans.push({ start: i, end: close + 1, tex: text.slice(i + 1, close), display: false });
      i = close + 1;
    } else {
      i += 1;
    }
  }
  return spans;
}

/** `text` cut into plain runs and math spans, in order. Joining every piece's text or raw gives `text` back. */
export function splitMath(text: string): MathPiece[] {
  const pieces: MathPiece[] = [];
  let at = 0;
  for (const span of mathSpans(text)) {
    if (span.start > at) pieces.push({ kind: "text", text: text.slice(at, span.start) });
    pieces.push({ kind: "math", tex: span.tex, display: span.display, raw: text.slice(span.start, span.end) });
    at = span.end;
  }
  if (at < text.length) pieces.push({ kind: "text", text: text.slice(at) });
  return pieces;
}

/** The span `index` falls strictly inside (after its first character), if any. */
export function spanAround(spans: readonly MathSpan[], index: number): MathSpan | undefined {
  return spans.find((s) => s.start < index && index < s.end);
}

// The first unescaped `delim` at or after `from`, or -1.
function findClose(text: string, from: number, delim: string): number {
  for (let j = from; j < text.length; j++) {
    if (text.startsWith(delim, j)) return j;
    if (text[j] === "\\") j += 1;
  }
  return -1;
}
