import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TRADE_WARS_BOOK_KEY,
  TRADE_WARS_BOOK_TITLE,
  answerTradeWarsDemoQa,
  createTradeWarsDemoLecture,
  type AudiobookBoardCard,
} from "../../src/demo/audiobook-fixture/trade-wars-lecture";
import { parseEpub } from "../../src/reading/epub/file/parse";
import { isEpub } from "../../src/reading/epub/file/sniff";
import { openZip } from "../../src/workshop/bindery/zip";

const EPUB_PATH = join(import.meta.dir, "../../src/demo/books", TRADE_WARS_BOOK_KEY);

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

describe("Trade Wars audiobook demo fixture", () => {
  test("exports expected book metadata and 5-act 30-minute lecture structure", () => {
    expect(TRADE_WARS_BOOK_KEY).toBe("trade-wars-class-wars.epub");
    expect(TRADE_WARS_BOOK_TITLE).toBe("贸易战就是阶级战");

    const lecture = createTradeWarsDemoLecture();
    expect(lecture.version).toBe(1);
    expect(lecture.bookId).toBe(TRADE_WARS_BOOK_KEY);
    expect(lecture.bookTitle).toBe(TRADE_WARS_BOOK_TITLE);
    expect(lecture.totalMinutes).toBe(30);
    expect(lecture.cursor.actIndex).toBe(0);
    expect(lecture.cursor.sentenceIndex).toBe(0);
    expect(lecture.acts).toHaveLength(5);

    const custom = createTradeWarsDemoLecture("custom-hash-123");
    expect(custom.bookId).toBe("custom-hash-123");

    const totalActMinutes = lecture.acts.reduce((sum, act) => sum + act.durationMinutes, 0);
    expect(totalActMinutes).toBe(30);

    for (const [idx, act] of lecture.acts.entries()) {
      expect(act.index).toBe(idx);
      expect(act.status).toBe("ready");
      expect(act.sentences.length).toBeGreaterThanOrEqual(10);
      expect(act.sentences.length).toBeLessThanOrEqual(12);
      expect(act.pageRange).toBeDefined();
      const [startPage, endPage] = act.pageRange!;
      expect(startPage).toBeLessThanOrEqual(endPage);

      const cardsById = new Map<string, AudiobookBoardCard>(act.cards.map((c) => [c.id, c]));
      expect(cardsById.size).toBe(act.cards.length);

      for (const card of act.cards) {
        if (card.pages) {
          for (const page of card.pages) {
            expect(page).toBeGreaterThanOrEqual(startPage);
            expect(page).toBeLessThanOrEqual(endPage);
          }
        }
      }

      for (const sentence of act.sentences) {
        const card = cardsById.get(sentence.cardId);
        expect(card).toBeDefined();
        if (sentence.chainStepId) {
          expect(card?.kind).toBe("chain");
          const steps = card?.kind === "chain" ? card.steps ?? [] : [];
          expect(steps.some((step) => step.id === sentence.chainStepId)).toBe(true);
        }
        if (sentence.page !== undefined) {
          expect(sentence.page).toBeGreaterThanOrEqual(startPage);
          expect(sentence.page).toBeLessThanOrEqual(endPage);
        }
      }
    }
  });

  test("covers all 3 structured card types including causal steps and 2-column comparison", () => {
    const lecture = createTradeWarsDemoLecture();
    const allCards = lecture.acts.flatMap((act) => act.cards);
    const kinds = new Set(allCards.map((c) => c.kind));
    expect(kinds).toEqual(new Set(["thesis", "chain", "evidence"]));

    const chainCards = allCards.filter((c) => c.kind === "chain");
    expect(chainCards.some((c) => (c.steps?.length ?? 0) >= 2)).toBe(true);
    expect(chainCards.some((c) => (c.columns?.length ?? 0) === 2)).toBe(true);

    const evidenceCards = allCards.filter((c) => c.kind === "evidence");
    expect(evidenceCards.length).toBeGreaterThanOrEqual(5);
    for (const card of evidenceCards) {
      expect(card.quote?.trim().length).toBeGreaterThan(10);
      expect(card.pages?.length).toBeGreaterThan(0);
    }
  });

  test("preserves pinnedQas anchor integrity for the Act 3 domestic-savings question", () => {
    const lecture = createTradeWarsDemoLecture();
    expect(lecture.pinnedQas.length).toBeGreaterThanOrEqual(1);

    const pin = lecture.pinnedQas.find(
      (q) => q.question === "为什么国内储蓄率高一定会变成对外的贸易顺差？",
    );
    expect(pin).toBeDefined();

    const act = lecture.acts.find((a) => a.id === pin!.actId);
    expect(act).toBeDefined();
    expect(act!.index).toBe(2);

    const sentence = act!.sentences.find((s) => s.id === pin!.sentenceId);
    expect(sentence).toBeDefined();
    expect(pin!.summary.trim().length).toBeGreaterThan(10);
    expect(pin!.turns.map((t) => t.role)).toEqual(["user", "ai"]);
    for (const turn of pin!.turns) {
      expect(turn.text.trim().length).toBeGreaterThan(0);
    }
  });

  test("answerTradeWarsDemoQa returns grounded topic- and act-contextual answers", () => {
    const savings = answerTradeWarsDemoQa("为什么国内储蓄率高一定会变成对外的贸易顺差？", 2);
    expect(savings.answer).toMatch(/S\s*[-−]\s*I\s*=\s*NX/);
    expect(savings.summary.length).toBeGreaterThan(10);
    expect(savings.pages.length).toBeGreaterThan(0);

    const hobson = answerTradeWarsDemoQa("霍布森在《帝国主义》里讲了什么？", 1);
    expect(hobson.answer).toContain("霍布森");
    expect(hobson.pages).toContain(8);

    const hartz = answerTradeWarsDemoQa("德国哈茨改革和顺差有什么关系？", 2);
    expect(hartz.answer).toContain("哈茨改革");

    const fallbacks = [0, 1, 2, 3, 4].map((idx) => answerTradeWarsDemoQa("能展开解释一下这一段吗？", idx));
    expect(new Set(fallbacks.map((r) => r.summary)).size).toBe(5);
    for (const res of fallbacks) {
      expect(res.answer.trim().length).toBeGreaterThan(20);
      expect(res.pages.length).toBeGreaterThan(0);
    }
  });
});

describe("Trade Wars demo EPUB archive", () => {
  test("has uncompressed mimetype first and valid EPUB 3 ZIP/XHTML structure", () => {
    const bytes = new Uint8Array(readFileSync(EPUB_PATH));
    expect(bytes.length).toBeGreaterThan(5000);

    // OCF ZIP requirement: first local file header is "mimetype" stored uncompressed (method 0).
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    expect(readUint16LE(bytes, 8)).toBe(0);

    const nameLen = readUint16LE(bytes, 26);
    const extraLen = readUint16LE(bytes, 28);
    const decoder = new TextDecoder();
    const firstName = decoder.decode(bytes.subarray(30, 30 + nameLen));
    expect(firstName).toBe("mimetype");
    const mimetypeContent = decoder.decode(
      bytes.subarray(30 + nameLen + extraLen, 30 + nameLen + extraLen + "application/epub+zip".length),
    );
    expect(mimetypeContent).toBe("application/epub+zip");

    expect(isEpub(bytes)).toBe(true);

    const zip = openZip(bytes);
    expect(zip.entries[0]?.name).toBe("mimetype");
    expect(zip.text("mimetype")).toBe("application/epub+zip");
    expect(zip.has("META-INF/container.xml")).toBe(true);
    expect(zip.has("OEBPS/content.opf")).toBe(true);
    expect(zip.has("OEBPS/nav.xhtml")).toBe(true);

    const parser = new DOMParser();
    for (const entry of zip.entries) {
      if (!entry.name.endsWith(".xml") && !entry.name.endsWith(".opf") && !entry.name.endsWith(".xhtml")) {
        continue;
      }
      const source = zip.text(entry.name);
      expect(source).not.toBeNull();
      const parsed = parser.parseFromString(source!, "application/xml");
      expect(parsed.querySelector("parsererror")).toBeNull();
    }
  });

  test("parses via Reading Partner EPUB engine and matches all lecture quotes and pages", () => {
    const bytes = new Uint8Array(readFileSync(EPUB_PATH));
    const book = parseEpub(bytes);

    expect(book.pkg.title).toBe(TRADE_WARS_BOOK_TITLE);
    expect(book.pkg.language).toBe("zh-CN");
    expect(book.docs).toHaveLength(5);
    expect(book.nav.toc).toHaveLength(5);
    expect(book.nav.pageList).toHaveLength(25);

    const lecture = createTradeWarsDemoLecture();
    for (const act of lecture.acts) {
      const chapter = book.docs[act.index];
      expect(chapter).toBeDefined();
      expect(chapter.text.text.length).toBeGreaterThan(1000);

      const evidenceCards = act.cards.filter((c) => c.kind === "evidence");
      for (const card of evidenceCards) {
        if (card.quote) {
          expect(chapter.text.text).toContain(card.quote);
        }
      }
    }
  });
});
