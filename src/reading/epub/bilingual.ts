// Bilingual EPUB text deduplication for AI consumption (fulltext, chapter prep,
// audiobook). Keeps rendering, pagination tables, CFIs, highlights, and [p.N]
// page numbers completely untouched by stripping only paired translation blocks
// when building Fulltext.pages. Pure.

import type { EpubBook, SpineDocument } from "./file/parse";
import type { Pagination } from "./paginate";

const EXPLICIT_TRANSLATION_CLASSES = ["zh-translation", "rp-zh"] as const;

const BLOCK_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "div",
  "li",
  "dd",
  "dt",
  "blockquote",
  "figcaption",
  "caption",
]);

const NESTED_CONTAINER_TAGS = new Set(["li", "dd", "dt", "td"]);

const XML_NS = "http://www.w3.org/XML/1998/namespace";

// Never strip so much text that a Chinese-primary document becomes blank.
const MIN_REMAINING_RATIO = 0.15;

function langAttr(el: Element): string {
  const raw =
    el.getAttribute("lang") ??
    el.getAttributeNS(XML_NS, "lang") ??
    el.getAttribute("xml:lang") ??
    "";
  return raw.trim().toLowerCase();
}

function isZhLang(lang: string): boolean {
  return lang === "zh" || lang.startsWith("zh-") || lang.startsWith("zh_");
}

function hasExplicitTranslationClass(el: Element): boolean {
  const cls = el.getAttribute("class");
  if (!cls) return false;
  const tokens = cls.split(/\s+/);
  for (const name of EXPLICIT_TRANSLATION_CLASSES) {
    if (tokens.includes(name)) return true;
  }
  return false;
}

function hasAncestorIn(el: Element | null, set: ReadonlySet<Element>): boolean {
  let cur = el;
  while (cur) {
    if (set.has(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function hasNonEmptyNonZhTextBefore(container: Element, target: Element): boolean {
  const walk = (node: Node): boolean | "stop" => {
    for (const child of Array.from(node.childNodes)) {
      if (child === target) return "stop";
      if (child.nodeType === 3 || child.nodeType === 4) {
        if ((child.nodeValue ?? "").trim() !== "") return true;
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const lang = langAttr(el);
      if (isZhLang(lang) || hasExplicitTranslationClass(el)) continue;
      const res = walk(el);
      if (res === true || res === "stop") return res;
    }
    return false;
  };
  return walk(container) === true;
}

function isPairedZhBlock(el: Element, collected: ReadonlySet<Element>): boolean {
  const tag = el.localName.toLowerCase();
  if (!BLOCK_TAGS.has(tag)) return false;
  if (!isZhLang(langAttr(el))) return false;
  if (hasAncestorIn(el.parentElement, collected)) return false;

  const prev = el.previousElementSibling;
  if (prev && BLOCK_TAGS.has(prev.localName.toLowerCase())) {
    const prevLang = langAttr(prev);
    if (!isZhLang(prevLang) && !hasExplicitTranslationClass(prev) && (prev.textContent ?? "").trim() !== "") {
      return true;
    }
  }

  const parent = el.parentElement;
  if (parent && (tag === "div" || tag === "p") && NESTED_CONTAINER_TAGS.has(parent.localName.toLowerCase())) {
    if (!isZhLang(langAttr(parent)) && hasNonEmptyNonZhTextBefore(parent, el)) {
      return true;
    }
  }

  return false;
}

/**
 * Identify translation block elements inside a sanitized spine document.
 * Pass 1 matches explicit translation classes (`zh-translation`, `rp-zh`).
 * Pass 2 matches paired `lang="zh*"` sibling/nested blocks when the book or
 * document primary language is declared and non-Chinese.
 */
export function findBilingualTranslationElements(
  doc: Document,
  bookLanguage?: string | null,
): Set<Element> {
  const found = new Set<Element>();
  const body = doc.getElementsByTagName("body")[0] ?? doc.documentElement;
  if (!body) return found;

  // Pass 1: explicit translation block classes
  const all = Array.from(body.getElementsByTagName("*"));
  for (const el of all) {
    if (!hasExplicitTranslationClass(el)) continue;
    if (hasAncestorIn(el.parentElement, found)) continue;
    found.add(el);
  }

  // Pass 2: paired lang="zh*" blocks in explicitly non-Chinese books/documents
  const primaryLang = (bookLanguage?.trim() || langAttr(doc.documentElement)).toLowerCase();
  if (primaryLang !== "" && !isZhLang(primaryLang)) {
    for (const el of all) {
      if (found.has(el)) continue;
      if (isPairedZhBlock(el, found)) found.add(el);
    }
  }

  return found;
}

function countNonWhitespace(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13 && ch !== 160) n++;
  }
  return n;
}

/**
 * Character ranges in `doc.text.text` that belong to bilingual translation
 * blocks. Empty when no translation blocks exist or when stripping them would
 * leave less than 15% of the document's non-whitespace characters.
 */
export function excludedTextRanges(
  doc: SpineDocument,
  bookLanguage?: string | null,
): Array<[number, number]> {
  const elements = findBilingualTranslationElements(doc.doc, bookLanguage);
  if (elements.size === 0) return [];

  const text = doc.text.text;
  const raw: Array<[number, number]> = [];
  let excludedChars = 0;

  for (const run of doc.text.runs) {
    if (!hasAncestorIn(run.node.parentElement, elements)) continue;
    const start = run.start;
    const end = run.start + run.length;
    if (end <= start) continue;
    raw.push([start, end]);
    excludedChars += countNonWhitespace(text.slice(start, end));
  }

  if (excludedChars === 0) return [];
  const totalChars = countNonWhitespace(text);
  if (totalChars === 0 || (totalChars - excludedChars) / totalChars < MIN_REMAINING_RATIO) {
    return [];
  }

  raw.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of raw) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push([start, end]);
      continue;
    }
    const gap = text.slice(last[1], start);
    if (start <= last[1] || gap === "\n") {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  // Absorb a single trailing newline directly after an excluded block when it
  // would leave a doubled newline or trailing newline at document end.
  for (const range of merged) {
    const nextChar = text[range[1]];
    if (nextChar === "\n") {
      const after = text[range[1] + 1];
      if (after === undefined || after === "\n") range[1] += 1;
    }
  }

  return merged;
}

/**
 * Slice `[start, end)` from `text` while dropping any sub-ranges that overlap
 * `excluded`, keeping paragraph spacing tidy without altering offsets outside.
 */
export function sliceExcludingRanges(
  text: string,
  start: number,
  end: number,
  excluded: ReadonlyArray<[number, number]>,
): string {
  if (end <= start || excluded.length === 0) return text.slice(start, end);
  const parts: string[] = [];
  let cursor = start;
  for (const [exStart, exEnd] of excluded) {
    if (exEnd <= cursor) continue;
    if (exStart >= end) break;
    if (exStart > cursor) parts.push(text.slice(cursor, exStart));
    cursor = Math.max(cursor, exEnd);
  }
  if (cursor < end) parts.push(text.slice(cursor, end));
  if (parts.length === 0) return "";
  return parts.join("").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

/**
 * Extract page texts for AI consumption (Fulltext.pages), omitting paired
 * bilingual translation blocks while keeping exact 1:1 alignment with
 * `pagination.blocks` and `pageLocators`.
 */
export function aiBlockTexts(book: EpubBook, pagination: Pagination): string[] {
  const rangesBySpine = new Map<number, Array<[number, number]>>();
  for (const doc of book.docs) {
    const ranges = excludedTextRanges(doc, book.pkg.language);
    if (ranges.length > 0) rangesBySpine.set(doc.index, ranges);
  }

  return pagination.blocks.map((block) => {
    const doc = book.docs[block.spine];
    if (!doc) return "";
    const ranges = rangesBySpine.get(block.spine);
    if (!ranges) return doc.text.text.slice(block.charOffset, block.endOffset);
    return sliceExcludingRanges(doc.text.text, block.charOffset, block.endOffset, ranges);
  });
}
