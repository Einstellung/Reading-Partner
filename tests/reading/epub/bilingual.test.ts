import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { parseEpub } from "../../../src/reading/epub/file/parse";
import { blockTexts, characterRuler, paginate } from "../../../src/reading/epub/paginate";
import {
  EPUB_FULLTEXT_VERSION,
  FULLTEXT_VERSION,
  fulltextFrom,
  isEpubFulltextFresh,
} from "../../../src/reading/epub/fulltext";
import { buildEpub } from "./fixture";

function buildRichEpub(opts: {
  language?: string;
  docs: Array<{ name: string; body: string; bodyAttrs?: string }>;
  toc: Array<{ label: string; href: string }>;
  landmarks?: Array<{ types: string; label: string; href: string }>;
}): Uint8Array {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  files["mimetype"] = [strToU8("application/epub+zip"), { level: 0 }];
  files["META-INF/container.xml"] = strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);

  const xhtml = (title: string, body: string, bodyAttrs = "") => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>${title}</title></head>
<body${bodyAttrs ? ` ${bodyAttrs}` : ""}>${body}</body>
</html>`;

  for (const doc of opts.docs) {
    files[`OEBPS/${doc.name}`] = strToU8(xhtml(doc.name, doc.body, doc.bodyAttrs));
  }

  const tocItems = opts.toc.map((i) => `<li><a href="${i.href}">${i.label}</a></li>`).join("");
  const landmarkNav = opts.landmarks?.length
    ? `<nav epub:type="landmarks"><ol>${opts.landmarks
        .map((lm) => `<li><a epub:type="${lm.types}" href="${lm.href}">${lm.label}</a></li>`)
        .join("")}</ol></nav>`
    : "";
  files["OEBPS/nav.xhtml"] = strToU8(
    xhtml("Contents", `<nav epub:type="toc"><ol>${tocItems}</ol></nav>${landmarkNav}`),
  );

  const manifest = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    ...opts.docs.map(
      (d, i) => `<item id="c${i}" href="${d.name}" media-type="application/xhtml+xml"/>`,
    ),
  ].join("");
  const spine = opts.docs.map((_, i) => `<itemref idref="c${i}"/>`).join("");
  const lang = opts.language ?? "en";

  files["OEBPS/content.opf"] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:bilingual</dc:identifier>
    <dc:title>Bilingual Test</dc:title>
    <dc:language>${lang}</dc:language>
  </metadata>
  <manifest>${manifest}</manifest>
  <spine>${spine}</spine>
</package>`);

  return zipSync(files);
}

test("strips .zh-translation blocks from Fulltext.pages while keeping rendering text and pagination aligned", async () => {
  const bytes = buildEpub({
    docs: [
      {
        name: "ch1.xhtml",
        body: [
          `<h1>The Language of Life</h1>`,
          `<h1 class="zh-translation" lang="zh" xml:lang="zh">生命的语言</h1>`,
          `<p>DNA carries hereditary instructions across generations of living organisms.</p>`,
          `<p class="zh-translation" lang="zh" xml:lang="zh">DNA在生物体的世代之间传递遗传指令。</p>`,
          `<p>Modern AI models can learn the statistical grammar hidden inside biological sequences.</p>`,
          `<p class="zh-translation" lang="zh" xml:lang="zh">现代人工智能模型能够学习隐藏在生物序列中的统计语法。</p>`,
        ].join(""),
      },
    ],
    toc: [{ label: "1: The Language of Life", href: "ch1.xhtml" }],
  });

  const book = parseEpub(bytes);
  const pagination = await paginate(book, characterRuler(120));
  const rawPages = blockTexts(book, pagination);
  const ft = fulltextFrom(book, pagination);

  expect(ft.pages.length).toBe(pagination.blocks.length);
  expect(ft.pageLocators?.length).toBe(pagination.blocks.length);
  expect(rawPages.join("\n")).toContain("生命的语言");

  const aiText = ft.pages.join("\n");
  expect(aiText).toContain("The Language of Life");
  expect(aiText).toContain("DNA carries hereditary instructions");
  expect(aiText).toContain("Modern AI models can learn the statistical grammar");
  expect(aiText).not.toContain("生命的语言");
  expect(aiText).not.toContain("遗传指令");
  expect(aiText).not.toContain("统计语法");
  expect(ft.epubExtractVersion).toBe(EPUB_FULLTEXT_VERSION);
});

test("strips Reading Partner .rp-zh sibling and nested list translations", async () => {
  const bytes = buildEpub({
    docs: [
      {
        name: "ch1.xhtml",
        body: [
          `<p>First English sentence in the article.</p>`,
          `<p class="rp-zh" lang="zh">文章中的第一句英文。</p>`,
          `<ul><li>First list item.<div class="rp-zh" lang="zh">第一个列表项。</div></li></ul>`,
        ].join(""),
      },
    ],
    toc: [{ label: "Article", href: "ch1.xhtml" }],
  });

  const book = parseEpub(bytes);
  const pagination = await paginate(book, characterRuler(1800));
  const ft = fulltextFrom(book, pagination);
  const text = ft.pages.join("\n");

  expect(text).toContain("First English sentence in the article.");
  expect(text).toContain("First list item.");
  expect(text).not.toContain("文章中的第一句英文");
  expect(text).not.toContain("第一个列表项");
});

test("strips generic paired lang=zh-CN sibling blocks in non-Chinese books", async () => {
  const bytes = buildRichEpub({
    language: "en",
    docs: [
      {
        name: "ch1.xhtml",
        body: [
          `<p>Original English paragraph explaining the hypothesis clearly.</p>`,
          `<p lang="zh-CN">清晰解释这一假设的原始英文段落译文。</p>`,
        ].join(""),
      },
    ],
    toc: [{ label: "Chapter 1", href: "ch1.xhtml" }],
  });

  const book = parseEpub(bytes);
  const pagination = await paginate(book, characterRuler(1800));
  const ft = fulltextFrom(book, pagination);
  const text = ft.pages.join("\n");

  expect(text).toContain("Original English paragraph");
  expect(text).not.toContain("原始英文段落译文");
});

test("never strips a Chinese-primary EPUB or leaves less than 15% text", async () => {
  const zhOnly = buildRichEpub({
    language: "zh-CN",
    docs: [
      {
        name: "ch1.xhtml",
        body: [
          `<p>这是中文原书的第一段。</p>`,
          `<p lang="zh-CN">这是中文原书的第二段，不会被当成译文删掉。</p>`,
        ].join(""),
      },
    ],
    toc: [{ label: "第一章", href: "ch1.xhtml" }],
  });
  const zhBook = parseEpub(zhOnly);
  const zhFt = fulltextFrom(zhBook, await paginate(zhBook, characterRuler(1800)));
  expect(zhFt.pages.join("\n")).toContain("这是中文原书的第二段");

  // Safety rail: if tagged translation covers > 85% of non-whitespace text, keep all text.
  const mostlyTagged = buildRichEpub({
    language: "en",
    docs: [
      {
        name: "ch1.xhtml",
        body: [
          `<p>Hi.</p>`,
          `<p class="zh-translation" lang="zh">这是一段非常长非常长的中文正文内容，用来验证安全保护阈值生效时不会被整章清空。</p>`,
        ].join(""),
      },
    ],
    toc: [{ label: "Chapter 1", href: "ch1.xhtml" }],
  });
  const mBook = parseEpub(mostlyTagged);
  const mFt = fulltextFrom(mBook, await paginate(mBook, characterRuler(1800)));
  expect(mFt.pages.join("\n")).toContain("安全保护阈值");
});

test("populates OutlineItem.nonBody from landmarks, epub:type, and role without overriding Preface or numbered chapters", async () => {
  const bytes = buildRichEpub({
    docs: [
      { name: "cover.xhtml", body: `<p>Cover</p>` },
      { name: "preface.xhtml", body: `<section epub:type="preface" role="doc-preface"><p>Preface text.</p></section>` },
      { name: "ch1.xhtml", body: `<section epub:type="chapter"><p>Body text.</p></section>` },
      { name: "idx.xhtml", body: `<section epub:type="index" role="doc-index"><p>Alpha, 1</p></section>` },
    ],
    toc: [
      { label: "Cover", href: "cover.xhtml" },
      { label: "Preface", href: "preface.xhtml" },
      { label: "1: Body", href: "ch1.xhtml" },
      { label: "Custom Back List", href: "idx.xhtml" },
    ],
    landmarks: [
      { types: "cover", label: "Cover", href: "cover.xhtml" },
      { types: "preface", label: "Preface", href: "preface.xhtml" },
    ],
  });

  const book = parseEpub(bytes);
  const ft = fulltextFrom(book, await paginate(book, characterRuler(1800)));
  expect(ft.outline.map((o) => [o.title, Boolean(o.nonBody)])).toEqual([
    ["Cover", true],
    ["Preface", false],
    ["1: Body", false],
    ["Custom Back List", true],
  ]);
});

test("isEpubFulltextFresh detects stale EPUB caches missing epubExtractVersion", () => {
  expect(
    isEpubFulltextFresh({
      version: FULLTEXT_VERSION,
      kind: "epub",
      paginationVersion: 2,
      status: "ok",
      pages: ["hello"],
      outline: [],
    }),
  ).toBe(false);
  expect(
    isEpubFulltextFresh({
      version: FULLTEXT_VERSION,
      kind: "epub",
      paginationVersion: 2,
      epubExtractVersion: EPUB_FULLTEXT_VERSION,
      status: "ok",
      pages: ["hello"],
      outline: [],
    }),
  ).toBe(true);
});
