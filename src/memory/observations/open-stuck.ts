// Which stuck points of a book are still open (docs/48, 消费侧). The program
// decides this, not a nightly pass: the answer has to be right on the turn the
// reader is having, and everything it needs is already in the observations the
// turn holds.
//
// A stuck point closes only on later evidence that the reader got it, in their
// own words. Two ways:
// - an understood-concept or can-explain that names it in `resolves`, written
//   with mastery `reader-recalled-one-relation` (an independent, correct
//   paraphrase; what is still untested sits in `unverified`) or
//   `verified-transfer` (applied on a new case), and backed by a line the
//   reader said (tools.ts refuses the field otherwise);
// - verified transfer (or a legacy understood-concept written before mastery
//   levels existed) naming the stuck point's id in its body.
// "The AI explained it again", "the reader said 懂了 / parroted a formula", or
// partial recall merely mentioning the id do NOT close a stuck point.
//
// Two read-time projections cover what was written before `resolves` existed,
// without rewriting the synced files: a stuck point whose own summary says it
// was resolved, and one whose summary records the reader grasping it with only
// verification or transfer left ("已抓住……迁移尚待验证"). Neither is open: it
// is ground the reader has covered, and re-teaching it is the failure below.
//
// The cost of the rule runs the other way too: a stuck point the reader has
// quietly got over stays here until something records it, and the companion
// explains it once more. That is the failure the reader can see and forgive;
// the other one — dropping a stuck point that is still open — is the one they
// cannot.

import { mentionedIds } from "./links";
import {
  closesStuckPoint,
  type MasteryEvidenceLevel,
  type Observation,
  type ObservationType,
} from "./types";

// Negative / still-stuck / unresolved cues in the same sentence as a referenced
// observation id. When present, the mention is noting a continuing gap (e.g.
// "同一节里纯统计量‘标准差本身’他反而给不出复述，只报不懂（见 m-be83aa418ae54ab2）")
// and must NEVER close the referenced stuck point.
const NEGATIVE_MENTION_RE =
  /(?:不懂|没懂|未懂|给不出复述|说不出|答不上|说不清|不理解|不清楚|不明白|仍卡|卡住|还是不懂|仍然不懂|依然不懂|未解决|没解决|未验收|待验收|未过|没过|仍有疑问|仍混淆|还混淆|又模糊|模糊了|忘了|待确认|尚未理解|尚未掌握|未能|无法解释|待复核|反例|复发|只报不懂|\bstill\s+(?:stuck|confused|unclear|open|fuzzy)\b|\bcannot\s+explain\b|\bcan't\s+explain\b|\bcouldn't\s+explain\b|\bnot\s+yet\b|\bunresolved\b|\bunverified\b|\bdidn't\s+get\b|\bdoes(?:n't|\s+not)\s+understand\b|\bfailed\s+to\b|\bconfused\s+again\b|\bforgot\b)/i;

// Explicit positive resolution cues required when an observation id appears only
// inside a parenthetical cross-reference like "(见 m-...)" / "(see m-...)".
const POSITIVE_RESOLUTION_RE =
  /(?:已解决|解决|已过|搞懂|弄懂|理解了|掌握了|已理解|已掌握|复述正确|准确复述|顺利迁移|已清除|关闭|\bclosed\b|\bclosing\b|\bresolved\b|\bresolving\b|\bgot\s+it\b|\blanded\b|\bmastered\b|\bapplied\b|\bsolved\b|\bcleared\b|\bverified\b)/i;

// Retracted / misattributed stuck-point: the AI recorded that it misidentified
// the passage or formula and this was never the reader's stuck point.
const RETRACTED_STUCK_RE =
  /(?:不是(?:他|她|读者)?的?卡点|公式认错了|认错了|不是卡点|\bmisidentified\b|\bnot\s+(?:the\s+)?reader'?s\s+stuck\s*point\b|\bfalse\s+stuck\s*point\b)/i;

// A legacy stuck-point whose summary explicitly records that the reader already
// understood/passed it, without any remaining gap or unverified note.
const SELF_RESOLVED_SUMMARY_RE =
  /^(?:已理解|已掌握|已搞懂|已弄懂|已解决)|(?:（已过）|\(已过\)|\[已过\]|已过[。！!]?$)/;

const REMAINING_GAP_SUMMARY_RE =
  /(?:但|不过|仍|未|没|不|卡|待|混淆|模糊|疑|问|\bbut\b|\bhowever\b|\bstill\b|\byet\b|\bunverified\b|\bstuck\b|\bconfused\b)/i;

const UNRESOLVED_BODY_RE =
  /(?:未验收|待验收|未解决|仍不懂|还是不懂|仍卡|尚未验证|待确认|\bunverified\b|\bstill\s+stuck\b|\bnot\s+yet\s+verified\b)/i;

// The reader putting it in their own words, as a summary records it.
const GRASP_CUE_RE =
  /已抓住|抓住了|复述出|复述了|准确复述|正确复述|用自己的话|已理解|已掌握|已搞懂|已弄懂|概括出|主动解释|\b(?:paraphrased|restated|grasped)\b|\bin (?:their|his|her) own words\b|\bexplained (?:it )?back\b/i;

// Anything in the same summary that says a gap is still there. "仍待" and
// "尚待" are verification still owed, not confusion, and do not count. Read
// outside quotation marks: a quoted phrase is the reader's or the book's words
// ("缩放但保持正交"), not the summary's verdict.
const STILL_CONFUSED_RE =
  /不理解|不明白|不清楚|不懂|没懂|没听懂|没把握|不确定|仍(?!待)|还是|依然|混淆|搞混|误(?:以为|把|将|解|认)|说成|区分|分不清|卡在|卡住|但|却|反而|忘了|模糊|疑问|纠正|泛化|错|\bstill\b|\bconfus|\bmistak|\bbut\b|\bhowever\b|\bforgot\b|\bover-?generali[sz]|\bcorrect(?:ed|ion)\b|\bwrong|\bincorrect|\bmisread|\bmisunderst/i;
const QUOTED_SPAN_RE = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g;

/**
 * Whether a summary records the reader grasping something with no gap left
 * beyond verification or transfer: "复述出奇异值是拉伸倍数，新矩阵迁移尚待验证".
 * Any sign of a remaining confusion in the same summary ("但仍以……需区分……")
 * keeps it a gap.
 */
export function recordsGraspedProgress(summary: string): boolean {
  const s = summary.trim();
  return GRASP_CUE_RE.test(s) && !STILL_CONFUSED_RE.test(s.replace(QUOTED_SPAN_RE, ""));
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?:\r?\n|[。！？；;]+|[.!?](?:\s+|$))/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Whether `body` mentions `targetId` in a positive, closing context rather than
 * a negative/still-stuck reference (such as "只报不懂（见 m-be83aa418ae54ab2）")
 * or a bare parenthetical cross-reference without resolution semantics.
 */
export function isClosingReference(body: string, targetId: string): boolean {
  if (!body || !targetId) return false;
  const escaped = escapeRegExp(targetId);
  const idRe = new RegExp(`\\b${escaped}\\b`, "i");
  const bareParenRefRe = new RegExp(
    `[（(]\\s*(?:见|详见|参见|参考|see|cf\\.?|ref\\.?)\\s*[:：]?\\s*${escaped}\\s*[)）]`,
    "i",
  );
  for (const sentence of splitSentences(body)) {
    if (!idRe.test(sentence)) continue;
    if (NEGATIVE_MENTION_RE.test(sentence)) continue;
    // A bare "(见 m-...)" / "(see m-...)" cross-reference does not close a
    // stuck point unless the sentence itself explicitly states resolution.
    const strippedParen = sentence.replace(bareParenRefRe, "");
    const onlyBareParen = !idRe.test(strippedParen);
    if (onlyBareParen && !POSITIVE_RESOLUTION_RE.test(sentence)) continue;
    return true;
  }
  return false;
}

/**
 * Whether a stuck-point observation was explicitly retracted as an AI
 * misidentification rather than a real reader gap (e.g. "更正：...不是他的卡点").
 */
export function isRetractedStuckPoint(obs: Pick<Observation, "type" | "summary" | "body">): boolean {
  if (obs.type !== "stuck-point") return false;
  return RETRACTED_STUCK_RE.test(obs.summary);
}

/**
 * Whether a legacy stuck-point observation's own summary records full
 * resolution with no remaining-gap or unverified markers.
 */
export function isSelfResolvedStuckPoint(
  obs: Pick<Observation, "type" | "summary" | "body" | "unverified">,
): boolean {
  if (obs.type !== "stuck-point") return false;
  if (obs.unverified?.trim()) return false;
  const summary = obs.summary.trim();
  if (!SELF_RESOLVED_SUMMARY_RE.test(summary)) return false;
  if (REMAINING_GAP_SUMMARY_RE.test(summary)) return false;
  if (UNRESOLVED_BODY_RE.test(obs.body)) return false;
  return true;
}

/**
 * Whether a stuck-point observation's own summary records the reader grasping
 * it, transfer still pending — progress filed under the wrong type before
 * observation_update refused that (guardrails.ts). Read as covered ground.
 */
export function isGraspedProgressStuckPoint(obs: Pick<Observation, "type" | "summary">): boolean {
  return obs.type === "stuck-point" && recordsGraspedProgress(obs.summary);
}

// The types and mastery levels a `resolves` closing counts for. The same set
// tools.ts checks at write time, held again here so a file written by hand or
// by another build cannot close anything on weaker evidence.
const RESOLVING_TYPES: ReadonlySet<ObservationType> = new Set(["understood-concept", "can-explain"]);
const RESOLVING_MASTERY: ReadonlySet<MasteryEvidenceLevel> = new Set([
  "reader-recalled-one-relation",
  "verified-transfer",
]);

export function isResolvingObservation(
  o: Pick<Observation, "type" | "mastery" | "resolves">,
): boolean {
  return (
    (o.resolves?.length ?? 0) > 0 &&
    RESOLVING_TYPES.has(o.type) &&
    o.mastery !== undefined &&
    RESOLVING_MASTERY.has(o.mastery)
  );
}

interface ClosingEvent {
  day: string;
  closerId: string;
}

// The book's open stuck points, in the order they were handed in (the store
// lists newest-updated first, so a caller that passed that list gets them
// newest first without asking).
//
// Scoped to one book by `bookId` alone. An observation that carries no bookId
// is not this book's: the field is absent on everything written before it
// existed and on anything not about one book, and guessing from page numbers in
// a body is what docs/09 measured as wrong.
export function openStuckPoints(
  observations: readonly Observation[],
  bookId: string,
): Observation[] {
  if (!bookId) return [];
  const stuck = observations.filter(
    (o) =>
      o.type === "stuck-point" &&
      o.bookId === bookId &&
      !isRetractedStuckPoint(o) &&
      !isSelfResolvedStuckPoint(o) &&
      !isGraspedProgressStuckPoint(o),
  );

  // Every positive closing understood-concept referencing each observation id,
  // over every observation and not only this book's: an id names one observation
  // wherever it is stored, and the reader can well get a book's stuck point
  // while reading another one. Negative/still-stuck references never close.
  const closingsByTarget = new Map<string, ClosingEvent[]>();
  const addClosing = (id: string, ev: ClosingEvent) => {
    const list = closingsByTarget.get(id);
    if (list) list.push(ev);
    else closingsByTarget.set(id, [ev]);
  };
  for (const o of observations) {
    if (isResolvingObservation(o)) {
      for (const id of o.resolves ?? []) addClosing(id, { day: o.created, closerId: o.id });
    }
    if (o.type !== "understood-concept") continue;
    if (!closesStuckPoint(o)) continue;
    for (const id of mentionedIds(o.body, o.id)) {
      if (!isClosingReference(o.body, id)) continue;
      addClosing(id, { day: o.created, closerId: o.id });
    }
  }

  // Later relapse/reopening signals: a newer stuck-point or cannot-explain
  // (even in another book) referencing either the original stuck-point id or
  // the understood-concept that had closed it reopens the gap until an even
  // later closing understood-concept resolves it again.
  const latestRelapseByRef = new Map<string, string>();
  for (const o of observations) {
    if (o.type !== "stuck-point" && o.type !== "cannot-explain") continue;
    if (isRetractedStuckPoint(o) || isSelfResolvedStuckPoint(o) || isGraspedProgressStuckPoint(o)) {
      continue;
    }
    for (const id of mentionedIds(o.body, o.id)) {
      const seen = latestRelapseByRef.get(id);
      if (seen === undefined || o.created > seen) latestRelapseByRef.set(id, o.created);
    }
  }

  // Not older than the stuck point closes it — provided no strictly later
  // relapse reopened either the stuck point itself or the closing observation.
  // The same day counts: the understanding is written up the day it happens,
  // and a stuck point that survived its own resolution until midnight would be
  // asked about again in the same session it was cleared in.
  const isStillOpen = (s: Observation): boolean => {
    const events = closingsByTarget.get(s.id);
    if (!events || events.length === 0) return true;
    const directRelapse = latestRelapseByRef.get(s.id);
    const hasUnreopenedClosing = events.some(({ day, closerId }) => {
      if (day < s.created) return false;
      if (directRelapse !== undefined && directRelapse > day) return false;
      const closerRelapse = latestRelapseByRef.get(closerId);
      if (closerRelapse !== undefined && closerRelapse > day) return false;
      return true;
    });
    return !hasUnreopenedClosing;
  };

  const openStuck = stuck.filter(isStillOpen);
  const openStuckIds = new Set(openStuck.map((s) => s.id));
  const allStuckIds = new Set(observations.filter((o) => o.type === "stuck-point").map((s) => s.id));

  // Defense in depth against in-place `update` bypass: if an entry on disk was
  // rewritten into `understood-concept` with explicit non-closing mastery
  // (`reader-recalled-one-relation`, `reader-said-understood`,
  // `explained-to-reader`, or unrecognized mastery) without referencing any
  // stuck-point observation (i.e. it is not a progress child of an existing
  // stuck-point), keep it open until closed by a later `verified-transfer`.
  // Progress written as such is not that: an observation that names what it
  // resolves, or whose summary records the reader grasping it, was created as
  // progress.
  const openStandalonePartial = observations.filter((o) => {
    if (o.type !== "understood-concept" || o.bookId !== bookId) return false;
    if (closesStuckPoint(o)) return false;
    if ((o.resolves?.length ?? 0) > 0) return false;
    if (recordsGraspedProgress(o.summary)) return false;
    if (mentionedIds(o.body, o.id).some((ref) => allStuckIds.has(ref))) return false;
    return isStillOpen(o);
  });

  if (openStandalonePartial.length === 0) return openStuck;
  const openIds = new Set([...openStuckIds, ...openStandalonePartial.map((o) => o.id)]);
  return observations.filter((o) => openIds.has(o.id));
}
