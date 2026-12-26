// Classification of non-body front and back matter chapters so AI preparation
// and audiobook generation can skip transactional sections (cover, TOC,
// copyright, acknowledgements, bibliography, glossary, index, colophon) while
// preserving their page ranges in the chapter table so neighboring chapters do
// not swallow them. Pure.

import type { OutlineItem } from "../../fulltext/types";
import { chapterNumber, type BookChapter } from "./table";

// Specific transactional front/back matter tokens from EPUB structural
// semantics (epub:type) and DPUB-ARIA (role). Generic frontmatter, backmatter,
// bodymatter, and substantive sections (preface, foreword, introduction,
// prologue, epilogue, afterword, conclusion, appendix) are intentionally absent.
export const NON_BODY_EPUB_TYPES = new Set([
  // Front matter
  "cover",
  "titlepage",
  "halftitlepage",
  "fulltitlepage",
  "copyright-page",
  "imprint",
  "colophon",
  "dedication",
  "epigraph",
  "toc",
  "toc-brief",
  "landmarks",
  "loi",
  "lot",
  "loa",
  "lov",
  "seriespage",
  "other-credits",
  "contributors",
  "revision-history",
  "doc-toc",
  "doc-colophon",
  "doc-credit",
  "doc-credits",
  "doc-dedication",
  "doc-epigraph",
  "doc-notice",
  // Back matter
  "acknowledgments",
  "acknowledgements",
  "bibliography",
  "references",
  "notes",
  "endnotes",
  "footnotes",
  "rearnotes",
  "glossary",
  "index",
  "backlink",
  "errata",
  "credits",
  "permissions",
  "about-the-author",
  "doc-acknowledgments",
  "doc-bibliography",
  "doc-endnotes",
  "doc-glossary",
  "doc-index",
]);

function normalizeTitle(title: string): string {
  return (title ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:：·•\[\]()（）【】「」『』《》〈〉]+|[\s\-–—:：·•\[\]()（）【】「」『』《》〈〉]+$/g, "")
    .trim();
}

const SUBSTANTIVE_MATTER_TITLE = new RegExp(
  "^(?:" +
    // English substantive front/back matter kept for AI reading
    "preface|foreword|introduction|prologue|epilogue|afterword|conclusion|postscript|appendix|appendices" +
    // Chinese (Simplified + Traditional) substantive front/back matter
    "|前言|序|序言|自序|译序|導言|导言|引言|导论|導論|绪论|緒論|引子|尾声|尾聲|后记|後記|结语|結語|结论|結論|附录|附錄" +
    ")$",
  "i",
);

const NON_BODY_CHAPTER_TITLE = new RegExp(
  "^(?:" +
    // English front matter
    "cover|cover page|front cover" +
    "|half[- ]?title(?: page)?|title page|full title" +
    "|copyright(?: page| notice| and permissions)?|imprint|colophon" +
    "|dedication|epigraph" +
    "|praise(?: for .+)?|acclaim(?: for .+)?|advance praise(?: for .+)?" +
    "|also by(?: .+)?|other books by(?: .+)?|books by(?: .+)?" +
    "|series(?: page| list)?" +
    "|contents|table of contents|brief contents|contents in brief|detailed contents" +
    "|list of (?:figures|illustrations|tables|maps|charts|plates|boxes|abbreviations|acronyms|symbols|contributors)" +
    "|abbreviations|acronyms|publisher'?s note" +
    // English back matter
    "|acknowledg(?:e)?ments?" +
    "|notes|endnotes|chapter notes|source notes|notes and (?:references|sources|bibliography)" +
    "|references|bibliography|selected bibliography|further reading|suggested reading|works cited|sources" +
    "|glossary|glossary of terms" +
    "|index|subject index|name index|author index|general index" +
    "|about the authors?|about the editors?|about the translators?|about the publisher" +
    "|a note (?:on|about) the authors?|a note (?:on|about) the type" +
    "|note on the authors?|note on the type" +
    "|author'?s? bio(?:graphy)?|biographical note" +
    "|contributors?|credits|image credits|photo credits|illustration credits|figure credits|art credits" +
    "|permissions|copyright acknowledg(?:e)?ments?" +
    "|reading group guide|discussion questions|back cover|back ads?" +
    // Chinese (Simplified + Traditional) front matter
    "|封面|封底|扉页|扉頁|书名页|書名頁" +
    "|版权页?|版權頁?|版权信息|版權資訊|版权声明|版權聲明|出版说明|出版說明|图书在版编目" +
    "|献词|獻詞|题献|題獻|题记|題記" +
    "|赞誉|讚譽|推荐语|推薦語|媒体推荐|各界赞誉" +
    "|目录|目錄|简目|簡目|总目|總目|插图目录|图表目录|圖表目錄|缩略语表|縮略語表|缩写表" +
    // Chinese (Simplified + Traditional) back matter
    "|致谢|致謝|鸣谢|鳴謝|谢辞|謝辭" +
    "|注释|注釋|註釋|尾注|尾註|附注|附註|脚注|腳註" +
    "|参考文献|參考文獻|参考书目|參考書目|参考资料|參考資料|延伸阅读|延伸閱讀|推荐阅读|推薦閱讀|引用文献" +
    "|术语表|術語表|专业术语表|词汇表|詞彙表|名词解释|名詞解釋" +
    "|索引|人名索引|主题索引|主題索引|关键词索引" +
    "|作者简介|作者簡介|关于作者|關於作者|译者简介|譯者簡介|关于本书|版权与致谢|图片来源|圖片說明|字体说明|字體說明" +
    ")$",
  "i",
);

export function isSubstantiveMatterTitle(title: string): boolean {
  const norm = normalizeTitle(title);
  return norm !== "" && SUBSTANTIVE_MATTER_TITLE.test(norm);
}

export function isNonBodyChapterTitle(title: string): boolean {
  const norm = normalizeTitle(title);
  if (norm === "") return false;
  if (chapterNumber(norm) !== null) return false;
  if (SUBSTANTIVE_MATTER_TITLE.test(norm)) return false;
  return NON_BODY_CHAPTER_TITLE.test(norm);
}

export function isNonBodyEpubTypes(types: readonly string[]): boolean {
  for (const raw of types) {
    const token = raw.trim().toLowerCase();
    if (token && NON_BODY_EPUB_TYPES.has(token)) return true;
  }
  return false;
}

function outlineMarksNonBody(
  chapter: Pick<BookChapter, "title" | "startPage">,
  outline: readonly OutlineItem[],
): boolean {
  const target = normalizeTitle(chapter.title).toLowerCase();
  if (!target) return false;
  for (const item of outline) {
    if (!item.nonBody) continue;
    const itemTitle = normalizeTitle(item.title).toLowerCase();
    if (!itemTitle) continue;
    if (item.page === chapter.startPage && itemTitle === target) return true;
    if (itemTitle === target) return true;
  }
  return false;
}

export function classifyNonBodyChapters<T extends Pick<BookChapter, "title" | "startPage">>(
  chapters: readonly T[],
  outline?: readonly OutlineItem[],
): boolean[] {
  if (chapters.length === 0) return [];
  const flags = chapters.map((chapter) => {
    if (chapterNumber(chapter.title) !== null) return false;
    if (isSubstantiveMatterTitle(chapter.title)) return false;
    if (isNonBodyChapterTitle(chapter.title)) return true;
    if (outline && outline.length > 0 && outlineMarksNonBody(chapter, outline)) return true;
    return false;
  });
  // Safety rail: never skip every chapter of a book.
  if (flags.every(Boolean)) return chapters.map(() => false);
  return flags;
}

export function filterContentChapters<
  T extends Pick<BookChapter, "title" | "startPage"> & { status?: string },
>(chapters: readonly T[], outline?: readonly OutlineItem[]): T[] {
  if (chapters.length === 0) return [];
  const nonSkipped = chapters.filter((c) => c.status !== "skipped");
  const pool = nonSkipped.length > 0 ? nonSkipped : [...chapters];
  const flags = classifyNonBodyChapters(pool, outline);
  const kept = pool.filter((_, i) => !flags[i]);
  return kept.length > 0 ? kept : pool;
}
