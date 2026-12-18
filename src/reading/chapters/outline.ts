// Where a chapter table comes from when the PDF/EPUB carries one: its outline
// (docs/09). Only the top-level entries — unless level-0 entries are Part
// wrappers around numbered chapters, in which case those wrappers expand to their
// level-1 chapter children so the pipeline prepares real chapters instead of
// multi-hundred-page Part buckets.
//
// Whether the entries that come back are worth having is table.ts's question,
// not this file's: an outline is a source of starts, and every source goes
// through the same filter.

import type { OutlineItem } from "../../fulltext/types";
import { chapterNumber, chapterRanges, type ChapterEntry, type TableChapter } from "./table";

// Fewer top-level entries than this and the outline is not a table of contents.
// Two rather than three: this floor answers "is there any structure here at
// all", which is a different question from whether a table can steer a lecture
// (table.ts MIN_CHAPTERS).
export const MIN_OUTLINE_ENTRIES = 2;

const MAX_FLATTENED_ENTRIES = 60;

const PART_TITLE =
  /^(?:第\s*[零〇一二两三四五六七八九十百\d]+\s*[部分篇卷辑]|part\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b|book\s+(?:\d+|[ivxlcdm]+)\b)/i;

function isValidOutlineItem(item: OutlineItem, total: number): boolean {
  return item.page >= 1 && item.page <= total;
}

function topLevelOnly(outline: readonly OutlineItem[], total: number): ChapterEntry[] {
  return outline
    .filter((o) => o.level === 0 && isValidOutlineItem(o, total))
    .map((o) => ({ title: o.title, startPage: o.page }));
}

// The outline's top-level entries, in reading order, as chapter starts.
// Expands level-0 Part containers (e.g. "第一部分" -> "第一章..第三章") into
// their level-1 children when those children hold the real chapters and the total
// stays within MAX_FLATTENED_ENTRIES. Entries pointing outside the book are
// dropped rather than clamped.
export function outlineEntries(
  outline: readonly OutlineItem[],
  totalPages: number,
): ChapterEntry[] {
  const total = Math.max(1, Math.round(totalPages));
  const out: ChapterEntry[] = [];
  let expandedAny = false;

  for (let i = 0; i < outline.length; i++) {
    const item = outline[i];
    if (item.level !== 0) continue;

    const children: OutlineItem[] = [];
    for (let j = i + 1; j < outline.length && outline[j].level > 0; j++) {
      if (outline[j].level === 1 && isValidOutlineItem(outline[j], total)) {
        children.push(outline[j]);
      }
    }

    const parentIsPart = chapterNumber(item.title) === null && PART_TITLE.test(item.title.trim());
    const numberedChildren = children.filter((c) => chapterNumber(c.title) !== null).length;
    const expandWrapper =
      children.length >= 2 &&
      chapterNumber(item.title) === null &&
      (parentIsPart || numberedChildren >= 2);

    if (expandWrapper) {
      expandedAny = true;
      for (const child of children) {
        out.push({ title: child.title, startPage: child.page });
      }
    } else if (isValidOutlineItem(item, total)) {
      out.push({ title: item.title, startPage: item.page });
    }
  }

  if (expandedAny && out.length <= MAX_FLATTENED_ENTRIES) return out;
  return topLevelOnly(outline, total);
}

// The outline's chapters with page ranges, unfiltered, or null when the outline
// holds no structure. The caller that wants the filtered table asks
// pickChapterTable with outlineEntries instead; this one is for the retell,
// which walks whatever divisions the book offers and does not reject a thin
// table — a two-chapter walk is still a walk.
export function chaptersFromOutline(
  outline: readonly OutlineItem[],
  totalPages: number,
): TableChapter[] | null {
  const total = Math.max(1, Math.round(totalPages));
  const tops = outlineEntries(outline, total);
  if (tops.length < MIN_OUTLINE_ENTRIES) return null;
  const chapters = chapterRanges(tops, total, { fromFirstPage: true });
  return chapters.length >= MIN_OUTLINE_ENTRIES ? chapters : null;
}
