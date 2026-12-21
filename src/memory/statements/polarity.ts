// Which way a `known` statement points — "does not know X" or "understands X" —
// and what follows from that (docs/48, 读者自己写). Pure.
//
// Three rules hang off it, all measured on one real store (2026-12-20):
//
// - A question is not a statement about the reader. 14 of 59 standing known
//   statements were "does not know what X means", written because the tool
//   told the model a term question counts as saying so. They are permanent
//   claims about a gap that one answer closed. A negative known shaped like a
//   term question, or naming a page, is refused: the question is answered, and
//   a real stuck point is an observation.
// - Understanding shown on the spot is provisional. Half an hour after three of
//   those negatives the reader paraphrased the idea back and a positive known
//   was written; a positive known that paraphrases, or that overturns a
//   negative one, has to say what is still untested (`unverified`) or where it
//   stops holding (`boundary`).
// - Two contradicting knowns must not both stand. A positive known on the term
//   a standing negative known names supersedes it, at write time, and the same
//   matching drives the repair for the pairs already on disk (repair.ts).
//
// The matching is deliberately narrow — an explicit term (quoted, or after
// "什么是" / "not familiar with") of two or more characters, found verbatim in
// the positive text — so a miss leaves two statements standing, which is what
// happened before, rather than retiring a gap that is still there.

import type { GuardrailIssue } from "../observations/guardrails";
import { parseMessageAnchor } from "../observations/anchors";
import type { MasteryEvidenceLevel } from "../observations/types";
import type { Statement } from "./types";

const NEGATIVE_KNOWN_RE =
  /不知道|不(?:是很|太|大)?(?:清楚|了解|理解|懂|熟悉|认识|明白)|没(?:有)?(?:懂|明白|理解|听懂|听说|学过)|读不懂|看不懂|搞不懂|弄不懂|还是没|\bnot familiar with\b|\bunfamiliar with\b|\bdoes(?:n't| not) (?:know|understand)\b|\bdid(?:n't| not) (?:know|understand)\b|\bnever heard of\b|\bhas(?:n't| not) heard of\b/i;

// What a term or passage question looks like once it has been written down as
// a claim: "不知道“奇异值”是什么意思", "asked 'what is X'", "不懂第 95 页这段".
const QUESTION_SHAPED_RE =
  /是什么|什么是|什么叫|指什么|什么意思|是啥|啥意思|问[“"「]|\bwhat (?:is|are|does)\b|\bwhat .{1,40}\bmeans?\b|\basked\b/i;
const PAGE_LOCAL_RE = /\bp\.\s*\d+|第\s*\d+\s*页|\bpage\s+\d+/i;

// A known written as the reader putting the idea in their own words, which is
// evidence of understanding on the spot and nothing more.
const PARAPHRASE_RE =
  /理解为|理解成|复述|用自己的话|概括为|概括成|解释为|解释成|说成|\bparaphras|\brestat(?:e|ed|es|ing)\b|\bin (?:their|his|her) own words\b|\bunderstands? .{1,60}\bas\b|\bexplain(?:s|ed)? .{1,60}\bas\b/i;

// What a known that shows understanding says. Required, not merely the absence
// of a negative cue: "仍觉得「你还是没有给我解释」" is neither, and is no evidence
// that a gap closed.
const POSITIVE_CUE_RE =
  /理解为|理解成|理解了|明白了|懂了|搞懂|弄懂|掌握|熟悉|清楚|了解|知道|复述|概括为|能解释|会用|\bfamiliar with\b|\bknows?\b|\bunderstands?\b|\bgrasp|\bparaphras|\brestat/i;

// A known that records a wrong idea rather than understanding (section.ts reads
// these as historical misconceptions). It does not overturn "does not know X".
const MISCONCEPTION_RE =
  /把.{1,20}理解为|误以为|误把|错把|混淆|分不清|\bmistook\b|\bmistakenly\b|\bmisconception\b|\bconfused\b.+\bwith\b/i;

export function isNegativeKnownText(text: string): boolean {
  return NEGATIVE_KNOWN_RE.test(text);
}

export function isMisconceptionKnownText(text: string): boolean {
  return MISCONCEPTION_RE.test(text);
}

// A negative known that is a question or a passage the reader asked about.
export function isQuestionShapedNegativeKnown(text: string): boolean {
  if (!isNegativeKnownText(text)) return false;
  return QUESTION_SHAPED_RE.test(text) || PAGE_LOCAL_RE.test(text);
}

export function isParaphraseKnownText(text: string): boolean {
  return PARAPHRASE_RE.test(text);
}

const QUOTED_RE = /[“"「『‘]([^”"」』’\n]{1,24})[”"」』’]/g;
const WHAT_IS_RE = /什么是\s*([^\s，。、；;,.!?！？（(“"「”」《》]{2,8})(?=[\s，。、；;,.!?！？（(]|$)/g;
const CJK_NEGATIVE_TERM_RE =
  /(?:不知道|不清楚|不了解|不理解|不懂|不明白)\s*([^\s，。、；;,.!?！？（(“"「”」《》]{2,8}?)(?:[（(][^）)]*[）)])?\s*(?:指的是什么|是什么|指什么|的意思|是啥)/g;
const UNFAMILIAR_TERM_RE = /不熟悉\s*([^\s，。、；;,.!?！？（(“"「”」《》]{2,8})(?=[，。；;,.（(]|$)/g;
const LATIN_NEGATIVE_TERM_RE =
  /(?:not familiar with|unfamiliar with|(?:does(?:n't| not)|did(?:n't| not)) know(?: what)?|never heard of)\s+(?:the\s+|a\s+|an\s+)?([A-Za-z][\w-]*(?:\s+[A-Za-z][\w-]*){0,3})/gi;
const SENTENCE_PUNCT_RE = /[，。、？！?!,;；：:]/;
// A quoted stretch that is something the reader said rather than a term.
const UTTERANCE_RE = /[我你]/;
const STOP_TERMS = new Set(["什么", "这个", "那个", "这段", "这句", "这里", "it", "this", "that", "what"]);

function cleanTerm(raw: string): string | null {
  const term = raw.trim().replace(/^[“"「『‘]+|[”"」』’]+$/g, "").trim();
  const length = Array.from(term).length;
  const max = /^[\x20-\x7e]+$/.test(term) ? 40 : 16;
  if (length < 2 || length > max) return null;
  if (SENTENCE_PUNCT_RE.test(term) || /[《》]/.test(term)) return null;
  if (STOP_TERMS.has(term.toLowerCase())) return null;
  if (UTTERANCE_RE.test(term) || NEGATIVE_KNOWN_RE.test(term)) return null;
  return term;
}

// The terms a negative known names: what it says the reader does not know.
export function negativeKnownTerms(text: string): string[] {
  if (!isNegativeKnownText(text)) return [];
  const out = new Set<string>();
  for (const re of [QUOTED_RE, WHAT_IS_RE, CJK_NEGATIVE_TERM_RE, UNFAMILIAR_TERM_RE, LATIN_NEGATIVE_TERM_RE]) {
    for (const m of text.matchAll(re)) {
      const term = cleanTerm(m[1] ?? "");
      if (term) out.add(term);
    }
  }
  return [...out];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsTerm(text: string, term: string): boolean {
  if (/^[\x20-\x7e]+$/.test(term)) {
    return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(text);
  }
  return text.includes(term);
}

// A known that shows understanding: says so, is not negative, and is not a
// recorded misconception.
export function isPositiveKnownText(text: string): boolean {
  return (
    POSITIVE_CUE_RE.test(text) && !isNegativeKnownText(text) && !isMisconceptionKnownText(text)
  );
}

function isActiveKnown(s: Statement): boolean {
  return s.kind === "known" && !s.supersededBy;
}

// The standing negative knowns a positive known text overturns: those naming a
// term the text mentions. Empty for a text that is not itself positive.
export function overturnedNegativeKnowns(
  statements: readonly Statement[],
  text: string,
): Statement[] {
  if (!isPositiveKnownText(text)) return [];
  return statements.filter(
    (s) =>
      isActiveKnown(s) &&
      negativeKnownTerms(s.text).some((term) => mentionsTerm(text, term)),
  );
}

// When a statement's evidence says it happened, as [day, ms]: the day from the
// statement's own span, the ms from the message anchors that carry one. `edge`
// picks the earliest anchor (for the statement that has to come later) or the
// latest (for the one it has to come after).
function evidenceMoment(s: Statement, edge: "first" | "last"): [string, number] {
  const day = edge === "first" ? s.established : s.lastSupported;
  let ms: number | null = null;
  for (const e of s.evidence) {
    const ts = parseMessageAnchor(e)?.ts;
    if (ts === undefined) continue;
    if (ms === null || (edge === "first" ? ts < ms : ts > ms)) ms = ts;
  }
  return [day, ms ?? (edge === "first" ? Number.POSITIVE_INFINITY : 0)];
}

// Whether `later` was first held after everything behind `earlier`: a later
// day, or the same day with every message anchor strictly after. A same-day
// pair that no anchor can order is not ordered.
function isStrictlyLater(later: Statement, earlier: Statement): boolean {
  const [laterDay, laterMs] = evidenceMoment(later, "first");
  const [earlierDay, earlierMs] = evidenceMoment(earlier, "last");
  if (!laterDay || !earlierDay) return false;
  if (laterDay !== earlierDay) return laterDay > earlierDay;
  if (!Number.isFinite(laterMs) || earlierMs === 0) return false;
  return laterMs > earlierMs;
}

export interface OverturnedPair {
  negativeId: string;
  positiveId: string;
}

// Standing negative knowns contradicted by a later standing positive known on
// the same term, each paired with the newest such positive. Only a positive the
// reader wrote retires a gap: what the reader said about themselves outranks
// what a dream concluded (docs/48), and a dream's positive is the weaker claim.
export function overturnedNegativeKnownPairs(statements: readonly Statement[]): OverturnedPair[] {
  const positives = statements
    .filter((s) => isActiveKnown(s) && s.author === "reader" && isPositiveKnownText(s.text))
    .sort((a, b) => b.established.localeCompare(a.established) || b.id.localeCompare(a.id));
  const out: OverturnedPair[] = [];
  for (const negative of statements) {
    if (!isActiveKnown(negative)) continue;
    const terms = negativeKnownTerms(negative.text);
    if (terms.length === 0) continue;
    const positive = positives.find(
      (p) =>
        p.id !== negative.id &&
        terms.some((term) => mentionsTerm(p.text, term)) &&
        isStrictlyLater(p, negative),
    );
    if (positive) out.push({ negativeId: negative.id, positiveId: positive.id });
  }
  return out;
}

export interface ReaderKnownWriteInput {
  kind: string;
  text: string;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  boundary?: string;
  // The write retires a standing negative known, named or matched.
  overturnsNegative: boolean;
}

// The checks statement_write adds for the reader's own known statements, on top
// of the shared guardrails (observations/guardrails.ts). Errors only.
export function validateReaderKnownWrite(input: ReaderKnownWriteInput): GuardrailIssue[] {
  if (input.kind !== "known") return [];
  const text = input.text.trim();
  const issues: GuardrailIssue[] = [];
  if (isQuestionShapedNegativeKnown(text)) {
    issues.push({
      code: "question-shaped-known",
      severity: "error",
      message:
        "Nothing was written: this reads as a question the reader asked (what a term means, " +
        "what a passage says), and a question is not a statement about them. Answer it. If " +
        "they are really stuck on it, that is a stuck-point observation (observation_update). " +
        'Write a negative known only for a lasting gap they state about themselves ("I have ' +
        'never studied statistics"), without the page or the question in it.',
    });
    return issues;
  }
  const hasQualifier = Boolean(input.unverified?.trim() || input.boundary?.trim());
  const onTheSpot =
    input.overturnsNegative ||
    isParaphraseKnownText(text) ||
    input.mastery === "reader-recalled-one-relation";
  if (
    !isNegativeKnownText(text) &&
    onTheSpot &&
    input.mastery !== "verified-transfer" &&
    !hasQualifier
  ) {
    issues.push({
      code: "unverified-paraphrase",
      severity: "error",
      message:
        "Nothing was written: understanding shown on the spot (a paraphrase in their own words" +
        (input.overturnsNegative ? ", of something a standing known says they did not know" : "") +
        ") is provisional. Pass `unverified` (what has not been tested yet, e.g. applying it to " +
        "a new case) and/or `boundary` (where their version stops holding), or record it as an " +
        "observation with observation_update instead.",
    });
  }
  return issues;
}
