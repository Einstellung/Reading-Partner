// The sentence splitter for the spoken briefing (docs/33). The rule cases below
// use briefing-shaped text; the property cases at the bottom are the acceptance
// bar, because the splitter's whole difficulty is that it must reach the same
// answer without having seen the end of the text.

import { expect, test } from "bun:test";
import { normalizeForSpeech } from "../../../src/voice/speech/normalize";
import {
  type SpokenSentence,
  createSpeechSplitter,
  splitForSpeech,
  splitSentences,
} from "../../../src/voice/speech/split";

function texts(sentences: SpokenSentence[]): string[] {
  return sentences.map((s) => s.text);
}

// --- the boundaries docs/33 names ------------------------------------------

test("a hard boundary ends a sentence and stays in it", () => {
  expect(texts(splitSentences("好的。真的吗？是的！其一；其二："))).toEqual([
    "好的。",
    "真的吗？",
    "是的！",
    "其一；",
    "其二：",
  ]);
});

test("a newline ends a sentence and is not said", () => {
  expect(texts(splitSentences("第一条\n第二条"))).toEqual(["第一条", "第二条"]);
});

test("a soft boundary cuts only once the sentence is long enough", () => {
  // 好的 is two characters, so the comma after it passes; the one after
  // 今天有三条要闻 comes at ten and still passes; the last one is past twelve.
  expect(texts(splitSentences("开场。好的，今天有三条要闻，第一条是这个，说完了。"))).toEqual([
    "开场。",
    "好的，今天有三条要闻，第一条是这个，",
    "说完了。",
  ]);
});

test("the first sentence of a turn skips short soft boundaries until long enough", () => {
  expect(texts(splitSentences("好的，今天有三条要闻，第一条是这个，说完了。"))).toEqual([
    "好的，今天有三条要闻，第一条是这个，",
    "说完了。",
  ]);
  expect(texts(splitSentences("好的，今天有三条要闻。"))).toEqual([
    "好的，今天有三条要闻。",
  ]);
});

test("chars counts the code points handed to TTS", () => {
  for (const s of splitForSpeech("今天有三条。第一条，OpenAI 发布了 GPT-5。")) {
    expect(s.chars).toBe([...s.text].length);
  }
});

// --- what normalization running first buys ---------------------------------

test("no boundary lands inside a date, a URL, a number or an abbreviation", () => {
  expect(texts(splitForSpeech("生成于 2026-08-12，见 https://www.jiqizhixin.com/x ，作者是 Smith et al.。"))).toEqual([
    "生成于二零二六年八月十二日，",
    "见 jiqizhixin 链接，",
    "作者是 Smith 等人。",
  ]);
  // The ASCII period survives normalization, on purpose, and is not a boundary.
  expect(texts(splitForSpeech("总部在 U.S. 的 Inc. 公司。"))).toEqual(["总部在 U.S. 的 Inc. 公司。"]);
  expect(texts(splitForSpeech("显存 80GB，带宽 2TB/s，价格 ¥12,000。"))).toEqual([
    "显存八十 G B，带宽二 T B 每秒，",
    "价格一万两千元。",
  ]);
});

// --- streaming --------------------------------------------------------------

function stream(chunks: string[]): SpokenSentence[] {
  const splitter = createSpeechSplitter();
  const out: SpokenSentence[] = [];
  for (const chunk of chunks) out.push(...splitter.push(chunk));
  out.push(...splitter.end());
  return out;
}

test("a sentence goes out on the chunk that finishes it, not at the end", () => {
  const splitter = createSpeechSplitter();
  expect(texts(splitter.push("首先，今天有三条。第二"))).toEqual(["首先，今天有三条。"]);
  expect(texts(splitter.push("条还没"))).toEqual([]);
  expect(texts(splitter.end())).toEqual(["第二条还没"]);
});

test("the first sentence holds past a short opening comma until long enough", () => {
  const splitter = createSpeechSplitter();
  expect(texts(splitter.push("好的，我"))).toEqual([]);
  expect(texts(splitter.push("们先看今天最重要的第一条，再"))).toEqual([
    "好的，我们先看今天最重要的第一条，",
  ]);
});

test("an English reply holds past a short opening comma and goes out at each sentence end", () => {
  const splitter = createSpeechSplitter();
  // normalize turns , ! ? ; : into their full-width forms on the way in.
  expect(texts(splitter.push("Sure, let"))).toEqual([]);
  expect(texts(splitter.push(" me check that for you. The"))).toEqual([
    "Sure，let me check that for you.",
  ]);
  expect(texts(splitter.push(" answer is yes! Any"))).toEqual(["The answer is yes！"]);
  expect(texts(splitter.end())).toEqual(["Any"]);
});

test("English punctuation is a boundary only with whitespace after it", () => {
  expect(texts(splitSentences("Yes. No? Maybe! Then, later"))).toEqual(["Yes.", "No?", "Maybe!", "Then, later"]);
  // A decimal point, a thousands separator and a clock time have no space.
  expect(texts(splitSentences("It rose 3.5 points to 1,000 at 10:30 today"))).toEqual([
    "It rose 3.5 points to 1,000 at 10:30 today",
  ]);
});

test("an abbreviation or an initial is not a sentence end", () => {
  expect(texts(splitSentences("Ask Dr. Smith at Acme Inc. about J. K. Rowling and the U.S. market. Done."))).toEqual([
    "Ask Dr. Smith at Acme Inc. about J. K. Rowling and the U.S. market.",
    "Done.",
  ]);
  expect(texts(splitSentences("Use e.g. this one. Next"))).toEqual(["Use e.g. this one.", "Next"]);
});

test("end flushes a text that has no boundary at all", () => {
  expect(texts(stream(["没有任何", "边界"]))).toEqual(["没有任何边界"]);
  expect(texts(stream([]))).toEqual([]);
  expect(texts(stream([""]))).toEqual([]);
});

test("a rewrite that spans a chunk break still happens", () => {
  // The date, the URL and the abbreviation each arrive in pieces.
  expect(texts(stream(["生成于 2026-0", "8-12，见 https://ji", "qizhixin.com/x ，作者是 Smith et a", "l.。"]))).toEqual([
    "生成于二零二六年八月十二日，",
    "见 jiqizhixin 链接，",
    "作者是 Smith 等人。",
  ]);
});

// --- the property -----------------------------------------------------------

// Whatever the chunking, the sentences must be the ones the whole text gives.
const BRIEFINGS = [
  "今天有三条。第一条，OpenAI 发布了 GPT-5，上下文 400k。",
  "生成于 2026-08-12，见 https://www.jiqizhixin.com/articles/2026-08-12-8 ，作者是 Smith et al.。",
  "英伟达涨了 3.5%；分析师说这是 2026 年以来最大的一次。\n下一条：Anthropic 更新了 Claude。",
  "A100 的显存是 80GB，带宽 2TB/s，训练用了 12 小时，价格 ¥12,000。",
  "**要点。**模型说了三件事：一是 MoE，二是 RL，三是长上下文。\n- 明天继续。",
  "没有任何边界的一段话",
  "短",
  "Sure, let me check. The answer is 3.5 points, per Dr. Smith of Acme Inc. in the U.S. Okay!",
  "OK. 好的，我看一下。Then, the next one: GPT-5 at https://example.com/x. Done.",
];

function reference(text: string): SpokenSentence[] {
  return splitSentences(normalizeForSpeech(text));
}

test("feeding one character at a time gives the whole-text answer", () => {
  for (const text of BRIEFINGS) {
    expect(stream([...text])).toEqual(reference(text));
  }
});

test("breaking anywhere gives the whole-text answer", () => {
  // Every single break point, which covers breaking inside the date, inside the
  // URL, inside 2TB/s and inside "et al.".
  for (const text of BRIEFINGS) {
    const want = reference(text);
    for (let i = 0; i <= text.length; i++) {
      expect(stream([text.slice(0, i), text.slice(i)])).toEqual(want);
    }
  }
});

// A seeded generator, so a failure is reproducible and the suite does not
// change what it tests between runs.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function chunk(text: string, random: () => number): string[] {
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    const n = 1 + Math.floor(random() * 6);
    chunks.push(text.slice(i, i + n));
    i += n;
  }
  return chunks;
}

test("random chunking gives the whole-text answer", () => {
  for (const text of BRIEFINGS) {
    const want = reference(text);
    for (let seed = 1; seed <= 200; seed++) {
      expect(stream(chunk(text, mulberry32(seed)))).toEqual(want);
    }
  }
});

// Text built out of the pieces that make freezing hard: boundaries, digits,
// signs, markdown delimiters and the constructs whose rewrites span characters.
// This is what found the three holes the freeze rule now closes.
const PIECES = [
  "今", "天", "有", "三", "条", "。", "，", "、", "；", "：", "！", "？", "\n", " ",
  "0", "1", "2", "5", "8", "9", "-", "/", ".", ":", "%", "+", "~", ",", ";", "!", "?",
  "a", "G", "P", "T", "x", "s", "m", "#", ">", "*", "[", "]", "(", ")", "`", "|",
  "https://", "www.", "et al.", "2026-08-09", "GPT-5", "MoE", "¥", "°C", "“", "”", "《", "》",
  ". ", ", ", "? ", "! ", "; ", ": ", "Dr. ", "U.S. ", "word", "the", "  ", "\t",
];

test("chunking adversarial text gives the whole-text answer", () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const random = mulberry32(seed);
    let text = "";
    const pieces = 3 + Math.floor(random() * 30);
    for (let k = 0; k < pieces; k++) text += PIECES[Math.floor(random() * PIECES.length)];
    const want = reference(text);
    expect(stream([...text])).toEqual(want);
    expect(stream(chunk(text, random))).toEqual(want);
  }
});

// --- page citations & preserveLatin -----------------------------------------

test("page citations do not hold '[' open and block streaming freeze", () => {
  const zh = createSpeechSplitter();
  expect(texts(zh.push("第一句引用了 [p.3]。"))).toEqual([]);
  expect(texts(zh.push("第二句。"))).toEqual(["第一句引用了。"]);
  expect(texts(zh.end())).toEqual(["第二句。"]);

  const en = createSpeechSplitter();
  expect(texts(en.push("First cites [p.3] here. "))).toEqual([]);
  expect(texts(en.push("Second."))).toEqual(["First cites here."]);
  expect(texts(en.end())).toEqual(["Second."]);

  // A plain unclosed bracket still blocks freezing until the end.
  const open = createSpeechSplitter();
  expect(texts(open.push("First [note. Second."))).toEqual([]);
  expect(texts(open.end())).toEqual(["First，note.", "Second."]);
});

test("preserveLatin freezes English sentences ending in digits, %, or ] before Han", () => {
  const cited = createSpeechSplitter({ preserveLatin: true });
  expect(texts(cited.push("First sentence cites [p.3]. "))).toEqual([]);
  expect(texts(cited.push("Second sentence in 2026. "))).toEqual(["First sentence cites."]);
  expect(texts(cited.push("中文。"))).toEqual(["Second sentence in 2026."]);
  expect(texts(cited.end())).toEqual(["中文。"]);

  const year = createSpeechSplitter({ preserveLatin: true });
  expect(texts(year.push("It grew 12% in 2026. "))).toEqual([]);
  expect(texts(year.push("这是中文。"))).toEqual(["It grew 12% in 2026."]);
  expect(texts(year.end())).toEqual(["这是中文。"]);

  const pct = createSpeechSplitter({ preserveLatin: true });
  expect(texts(pct.push("Growth hit 12%. "))).toEqual([]);
  expect(texts(pct.push("这是中文。"))).toEqual(["Growth hit 12%."]);
  expect(texts(pct.end())).toEqual(["这是中文。"]);

  const range = createSpeechSplitter({ preserveLatin: true });
  expect(texts(range.push("Source notes [pp. 3-4]. "))).toEqual([]);
  expect(texts(range.push("中文。"))).toEqual(["Source notes."]);
  expect(texts(range.end())).toEqual(["中文。"]);

  // A citation spanning chunks stays held until its closing bracket arrives.
  const splitCite = createSpeechSplitter({ preserveLatin: true });
  expect(texts(splitCite.push('First [p.3 "a. '))).toEqual([]);
  expect(texts(splitCite.push('b"]. Second.'))).toEqual(["First."]);
  expect(texts(splitCite.end())).toEqual(["Second."]);
});

test("preserveLatin decides Chinese normalization per fragment, not stickily", () => {
  const chunked = createSpeechSplitter({ preserveLatin: true });
  expect(texts(chunked.push("中文 12%。"))).toEqual([]);
  expect(texts(chunked.push("In 2026, growth was 12%. "))).toEqual(["中文百分之十二。"]);
  expect(texts(chunked.push("Next."))).toEqual(["In 2026, growth was 12%."]);
  expect(texts(chunked.end())).toEqual(["Next."]);

  const chunkedEnd = createSpeechSplitter({ preserveLatin: true });
  expect(texts(chunkedEnd.push("中文 12%。"))).toEqual([]);
  expect(texts(chunkedEnd.push("In 2026, growth was 12%."))).toEqual(["中文百分之十二。"]);
  expect(texts(chunkedEnd.end())).toEqual(["In 2026, growth was 12%."]);

  const singleTwo = createSpeechSplitter({ preserveLatin: true });
  expect(texts(singleTwo.push("中文 12%。In 2026, growth was 12%."))).toEqual(["中文百分之十二。"]);
  expect(texts(singleTwo.end())).toEqual(["In 2026, growth was 12%."]);

  const singleThree = createSpeechSplitter({ preserveLatin: true });
  expect(texts(singleThree.push("中文 12%。In 2026, growth was 12%. Next."))).toEqual([
    "中文百分之十二。",
    "In 2026, growth was 12%.",
  ]);
  expect(texts(singleThree.end())).toEqual(["Next."]);

  // Ratios with spaces around ":" stay intact for Chinese normalization.
  const ratio = createSpeechSplitter({ preserveLatin: true });
  expect(texts(ratio.push("比例非常清楚地是 16: 9"))).toEqual([]);
  expect(texts(ratio.end())).toEqual(["比例非常清楚地是十六比九"]);
});

test("default splitter keeps non-preserveLatin BEFORE_EN and normalization behavior", () => {
  const splitter = createSpeechSplitter();
  expect(texts(splitter.push("First sentence cites [p.3]. "))).toEqual([]);
  expect(texts(splitter.push("Second sentence in 2026. "))).toEqual([]);
  expect(texts(splitter.push("中文。"))).toEqual([]);
  expect(texts(splitter.end())).toEqual([
    "First sentence cites.",
    "Second sentence in 二零二六.",
    "中文。",
  ]);

  const mixed = createSpeechSplitter();
  expect(texts(mixed.push("It grew 12% in 2026. "))).toEqual([]);
  expect(texts(mixed.push("这是中文。"))).toEqual([]);
  expect(texts(mixed.end())).toEqual(["It grew 百分之十二 in 二零二六.", "这是中文。"]);
});
