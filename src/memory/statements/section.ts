// The reader's statements as a prompt block, for a caller that is not the
// reading conversation (docs/48 消费侧, docs/60): it reads the same knowledge
// store the soul does, and this is the rendering it gets.
//
// One block per kind, because the kinds answer different questions. Profile
// statements say who this person is and how to pitch something to them; known
// statements say which terms they already have and which need a word of
// explanation (docs/info/91 读者懂什么); concern
// statements say what they are watching for right now, which is exactly what a
// day's triage sorts by and what a reading turn has no use for. The reading
// turn prints the profile half alone (live/memory-section.ts), so the two
// renderings are deliberately not one function.
//
// Pure, and nothing here is evidence about the world: it is about the person.

import { estimateTextTokens } from "../../budget/estimate";
import type { Statement } from "./types";

// Default staleness window for concerns that specify no expectedIntervalDays.
export const DEFAULT_CONCERN_STALE_DAYS = 30;
// Non-reading / standalone reader statement section cap (tokens).
export const DEFAULT_READER_SECTION_TOKEN_BUDGET = 300;
export const DEFAULT_PROFILE_CAP = 6;
export const DEFAULT_KNOWN_CAP = 4;
export const DEFAULT_CONCERN_CAP = 3;

const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Ephemeral session-progress remarks that leaked into `profile` statements
// (e.g. "感觉关于门的这部分我们就算学完了", "对 Jev 第 2 块感觉大致理解，要求继续",
// "收口", "忘了 o_proj 是干什么的"). Demoted beneath stable preferences so they
// do not crowd out durable teaching preferences under tight budgets.
const EPHEMERAL_PROGRESS_PROFILE_RE =
  /(?:学完了|大致理解|要求继续|表示明白了|说[“"]?OK|收口|忘了.{1,24}(?:干什么|是什么|怎么)|这部分.*学完|第\s*\d+\s*[块节章页])/;

// Durable, actionable teaching preferences that stay useful across books.
const STABLE_PREFERENCE_RE =
  /(?:喜欢|希望|偏好|先用人话|通俗|推导|举例|类比|直觉|图文|分步|不要上来|背景|严谨|简洁|\bwants?\b|\bprefers?\b|\bno\s+diagrams?\b|\bplain\s+language\b|\bderivations?\b|\bstep\s+by\s+step\b|\bbackground\b|\banalog(?:y|ies)\b|\bexamples?\b)/i;

// Known statements phrased as a reader's prior misconception or raw guess
// (e.g. "把似然理解为看到现象后推测原因的概率"). Recalled only when relevant
// and explicitly tagged so the model never treats them as confirmed knowledge.
const HISTORICAL_MISCONCEPTION_RE =
  /(?:把.{1,20}理解为|误以为|误把|错把|混淆|分不清|\bmistook\b|\bmistakenly\b|\bmisconception\b|\bconfused\b.+\bwith\b)/i;

function dayToUtcMs(day: string): number | null {
  const m = DAY_RE.exec(day);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function latestStatementDay(statements: readonly Statement[]): string | null {
  let latest: string | null = null;
  for (const s of statements) {
    if (s.supersededBy || !s.lastSupported) continue;
    if (latest === null || s.lastSupported > latest) latest = s.lastSupported;
  }
  return latest;
}

export function isConcernStale(s: Statement, referenceDay: string | null): boolean {
  if (s.kind !== "concern" || !referenceDay || !s.lastSupported) return false;
  const refMs = dayToUtcMs(referenceDay);
  const supMs = dayToUtcMs(s.lastSupported);
  if (refMs === null || supMs === null) return false;
  const ageDays = Math.floor((refMs - supMs) / DAY_MS);
  const windowDays = s.expectedIntervalDays ?? DEFAULT_CONCERN_STALE_DAYS;
  return ageDays > windowDays;
}

export function isHistoricalMisconceptionStatement(s: Statement): boolean {
  return s.kind === "known" && HISTORICAL_MISCONCEPTION_RE.test(s.text);
}

export function isWeakKnownStatement(s: Statement): boolean {
  return (
    s.kind === "known" &&
    (s.mastery === "explained-to-reader" || s.mastery === "reader-said-understood")
  );
}

export function isEphemeralProgressProfile(s: Statement): boolean {
  return s.kind === "profile" && EPHEMERAL_PROGRESS_PROFILE_RE.test(s.text);
}

export function isStableTeachingPreference(s: Statement): boolean {
  return s.kind === "profile" && STABLE_PREFERENCE_RE.test(s.text);
}

// Lightweight script-aware tokenization for relevance ranking (Latin/digit words,
// Greek/math symbols, and CJK bigrams). Pure and zero-dependency.
const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const LATIN_WORD_RE = /[A-Za-z0-9_]+(?:[-'][A-Za-z0-9_]+)*/g;
const GREEK_SYMBOL_RE = /[ΣΛΠΔΩαβγδεζηθλμνξπρστυφχψω∇]/g;

export function extractRelevanceTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  if (!text) return tokens;
  for (const m of text.matchAll(LATIN_WORD_RE)) {
    const raw = m[0];
    if (raw.length >= 2) tokens.add(raw.toLowerCase());
  }
  for (const m of text.matchAll(GREEK_SYMBOL_RE)) {
    tokens.add(m[0]);
  }
  let prevCjk = "";
  for (const ch of text) {
    if (CJK_CHAR_RE.test(ch)) {
      if (prevCjk) tokens.add(prevCjk + ch);
      prevCjk = ch;
    } else {
      prevCjk = "";
    }
  }
  return tokens;
}

export function relevanceOverlapCount(text: string, contextTokens: ReadonlySet<string>): number {
  if (contextTokens.size === 0 || !text) return 0;
  let hits = 0;
  for (const tok of extractRelevanceTokens(text)) {
    if (contextTokens.has(tok)) hits += 1;
  }
  return hits;
}

export interface StandingStatementOptions {
  /** Reference day "YYYY-MM-DD" for concern staleness filtering. Defaults to
   *  the latest `lastSupported` among active statements in the input. */
  asOfDay?: string;
  /** Observation ids known to be retracted/invalid (e.g. AI misidentified a
   *  stuck point). Statements resting solely on these ids are excluded. */
  invalidEvidenceIds?: ReadonlySet<string>;
}

function restsOnlyOnInvalidEvidence(
  s: Statement,
  invalidEvidenceIds?: ReadonlySet<string>,
): boolean {
  if (!invalidEvidenceIds || invalidEvidenceIds.size === 0) return false;
  const evidence = s.evidence ?? [];
  if (evidence.length === 0) return false;
  return evidence.every((id) => invalidEvidenceIds.has(id));
}

// Live statements of one kind — not superseded, not contradicted, not resting
// solely on retracted evidence, and for a concern not lapsed or stale — the
// reader's own words before what a pass concluded — they are not equally
// revisable, and the model acts on the first thing it reads
// (live/memory-section.ts says the same of the reading turn).
export function standingStatements(
  statements: readonly Statement[],
  kind: Statement["kind"],
  opts: StandingStatementOptions = {},
): Statement[] {
  const refDay = opts.asOfDay ?? latestStatementDay(statements);
  const live = statements.filter((s) => {
    if (s.kind !== kind) return false;
    if (s.supersededBy) return false;
    if (s.lapsed === true) return false;
    if (!s.text || s.text.trim() === "") return false;
    if ((s.contradictedBy?.length ?? 0) > 0) return false;
    if (restsOnlyOnInvalidEvidence(s, opts.invalidEvidenceIds)) return false;
    if (kind === "concern" && isConcernStale(s, refDay)) return false;
    if (kind === "known" && isWeakKnownStatement(s)) return false;
    return true;
  });
  return [...live.filter((s) => s.author === "reader"), ...live.filter((s) => s.author !== "reader")];
}

export interface StatementSelectionOptions extends StandingStatementOptions {
  /** Current book / question / snapshot text for relevance scoring. */
  contextText?: string;
  /** Observation ids active in the current book/turn (strong relevance match). */
  relevantObservationIds?: ReadonlySet<string>;
  /** Whether a reading/retell material anchors this turn. When false (door or
   *  non-reading turns), `known` statements are excluded unless relevant or
   *  explicitly allowed under a tiny store. */
  hasActiveMaterial?: boolean;
  maxProfile?: number;
  maxKnown?: number;
  maxConcern?: number;
  includeConcerns?: boolean;
  /** Allow unanchored `known` statements when no contextText is supplied
   *  (used by standalone `readerStatementSection` on small stores). */
  allowUnanchoredKnown?: boolean;
}

export interface SelectedStatements {
  profile: Statement[];
  known: Statement[];
  concern: Statement[];
}

function orderReaderFirst(list: readonly Statement[]): Statement[] {
  return [...list.filter((s) => s.author === "reader"), ...list.filter((s) => s.author !== "reader")];
}

function recencyBonus(day: string | undefined, refDay: string | null): number {
  if (!refDay || !day) return 0;
  const refMs = dayToUtcMs(refDay);
  const dMs = dayToUtcMs(day);
  if (refMs === null || dMs === null) return 0;
  const ageDays = Math.max(0, Math.floor((refMs - dMs) / DAY_MS));
  if (ageDays <= 7) return 10;
  if (ageDays <= 30) return 6;
  if (ageDays <= 90) return 2;
  return 0;
}

function evidenceOverlapCount(
  s: Statement,
  relevantObservationIds?: ReadonlySet<string>,
): number {
  if (!relevantObservationIds || relevantObservationIds.size === 0) return 0;
  let hits = 0;
  for (const id of s.evidence ?? []) {
    if (relevantObservationIds.has(id)) hits += 1;
  }
  return hits;
}

/**
 * Rank and cap statements for prompt injection:
 * - Excludes superseded, lapsed, contradicted, stale-concern, weak-known, and
 *   retracted-evidence statements.
 * - Keeps concise, stable teaching preferences for `profile` (demoting
 *   ephemeral session-progress lines).
 * - Ranks `known` by relevance to the current book/context and never dumps
 *   unrelated `known` statements globally.
 */
export function selectStatementsForContext(
  statements: readonly Statement[],
  opts: StatementSelectionOptions = {},
): SelectedStatements {
  const refDay = opts.asOfDay ?? latestStatementDay(statements);
  const contextTokens = extractRelevanceTokens(opts.contextText ?? "");
  const maxProfile = opts.maxProfile ?? DEFAULT_PROFILE_CAP;
  const maxKnown = opts.maxKnown ?? DEFAULT_KNOWN_CAP;
  const maxConcern = opts.maxConcern ?? DEFAULT_CONCERN_CAP;
  const hasContext =
    contextTokens.size > 0 || (opts.relevantObservationIds?.size ?? 0) > 0;

  const standingProfiles = standingStatements(statements, "profile", opts);
  const scoredProfiles = standingProfiles.map((s, idx) => {
    const stable = isStableTeachingPreference(s) ? 30 : 0;
    const ephemeral = isEphemeralProgressProfile(s) ? -50 : 0;
    const author = s.author === "reader" ? 10 : 0;
    const lex = Math.min(24, relevanceOverlapCount(s.text, contextTokens) * 6);
    const ev = Math.min(20, evidenceOverlapCount(s, opts.relevantObservationIds) * 10);
    const recent = recencyBonus(s.lastSupported, refDay);
    // Prefer concise preferences when ranking many profiles so budget fits more signal.
    const lengthPenalty = s.text.length > 120 ? -8 : 0;
    return {
      s,
      idx,
      ephemeral: ephemeral < 0,
      score: stable + ephemeral + author + lex + ev + recent + lengthPenalty,
    };
  });

  // If we have non-ephemeral profiles, drop ephemeral progress noise before capping.
  const hasNonEphemeral = scoredProfiles.some((p) => !p.ephemeral);
  const eligibleProfiles = hasNonEphemeral
    ? scoredProfiles.filter((p) => !p.ephemeral)
    : scoredProfiles;
  const pickedProfiles = orderReaderFirst(
    eligibleProfiles
      .sort(
        (a, b) =>
          b.score - a.score ||
          (b.s.lastSupported ?? "").localeCompare(a.s.lastSupported ?? "") ||
          a.idx - b.idx,
      )
      .slice(0, maxProfile)
      .map((p) => p.s),
  );

  let pickedKnown: Statement[] = [];
  if (maxKnown > 0) {
    const standingKnown = standingStatements(statements, "known", opts);
    if (opts.hasActiveMaterial !== false && hasContext) {
      const scoredKnown = standingKnown
        .map((s, idx) => {
          const evHits = evidenceOverlapCount(s, opts.relevantObservationIds);
          const lexHits = relevanceOverlapCount(s.text, contextTokens);
          const relevance = evHits * 40 + lexHits * 8;
          const bonus = (s.author === "reader" ? 4 : 0) + recencyBonus(s.lastSupported, refDay);
          return { s, idx, relevance, score: relevance + bonus };
        })
        .filter((k) => k.relevance > 0)
        .sort(
          (a, b) =>
            b.score - a.score ||
            (b.s.lastSupported ?? "").localeCompare(a.s.lastSupported ?? "") ||
            a.idx - b.idx,
        );
      pickedKnown = orderReaderFirst(scoredKnown.slice(0, maxKnown).map((k) => k.s));
    } else if (opts.allowUnanchoredKnown && !hasContext && standingKnown.length <= maxKnown) {
      pickedKnown = standingKnown;
    } else if (opts.allowUnanchoredKnown && hasContext) {
      const scoredKnown = standingKnown
        .map((s, idx) => {
          const lexHits = relevanceOverlapCount(s.text, contextTokens);
          return { s, idx, relevance: lexHits * 8 };
        })
        .filter((k) => k.relevance > 0)
        .sort((a, b) => b.relevance - a.relevance || a.idx - b.idx);
      pickedKnown = orderReaderFirst(scoredKnown.slice(0, maxKnown).map((k) => k.s));
    }
  }

  let pickedConcern: Statement[] = [];
  if (opts.includeConcerns && maxConcern > 0) {
    const standingConcerns = standingStatements(statements, "concern", opts);
    pickedConcern = orderReaderFirst(
      [...standingConcerns]
        .sort((a, b) => (b.lastSupported ?? "").localeCompare(a.lastSupported ?? ""))
        .slice(0, maxConcern),
    );
  }

  return { profile: pickedProfiles, known: pickedKnown, concern: pickedConcern };
}

export function formatStatementLine(s: Statement): string {
  const tags: string[] = [];
  if (isHistoricalMisconceptionStatement(s)) {
    tags.push("historical misconception — verify, do not treat as confirmed");
  }
  if (s.mastery) tags.push(`mastery: ${s.mastery}`);
  if (s.unverified?.trim()) tags.push(`unverified: ${s.unverified.trim()}`);
  if (s.boundary?.trim()) tags.push(`boundary: ${s.boundary.trim()}`);
  const meta = tags.length > 0 ? ` [${tags.join("; ")}]` : "";
  return `- ${s.text.trim()}${meta} (id ${s.id})`;
}

/**
 * Trim a rendered statement line to fit within `maxTokens` while preserving its
 * trailing `(id s-...)` suffix. Returns null if even a minimal line won't fit.
 */
export function fitStatementLineToBudget(s: Statement, maxTokens: number): string | null {
  const full = formatStatementLine(s);
  if (estimateTextTokens(full) <= maxTokens) return full;
  const suffix = `… (id ${s.id})`;
  const prefix = "- ";
  const overhead = estimateTextTokens(prefix + suffix);
  if (maxTokens <= overhead + 4) return null;
  const text = s.text.trim();
  let lo = 1;
  let hi = text.length;
  let best = "";
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = `${prefix}${text.slice(0, mid).trimEnd()}${suffix}`;
    if (estimateTextTokens(candidate) <= maxTokens) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best || null;
}

function fitBlockWithinBudget(
  heading: readonly string[],
  statements: readonly Statement[],
  remainingTokens: number,
): { lines: string[]; usedTokens: number; ids: string[] } {
  if (statements.length === 0 || remainingTokens <= 0) {
    return { lines: [], usedTokens: 0, ids: [] };
  }
  const headingText = heading.join("\n");
  const headingTokens = estimateTextTokens(headingText);
  if (headingTokens >= remainingTokens) {
    return { lines: [], usedTokens: 0, ids: [] };
  }
  const lines: string[] = [...heading];
  const ids: string[] = [];
  for (const s of statements) {
    const full = formatStatementLine(s);
    const candidate = [...lines, full].join("\n");
    if (estimateTextTokens(candidate) <= remainingTokens) {
      lines.push(full);
      ids.push(s.id);
      continue;
    }
    // If nothing has been added yet in this block, try fitting a trimmed line.
    if (ids.length === 0) {
      const allowance = remainingTokens - estimateTextTokens(lines.join("\n")) - 1;
      const trimmed = fitStatementLineToBudget(s, allowance);
      if (trimmed && estimateTextTokens([...lines, trimmed].join("\n")) <= remainingTokens) {
        lines.push(trimmed);
        ids.push(s.id);
      }
    }
    break;
  }
  if (ids.length === 0) return { lines: [], usedTokens: 0, ids: [] };
  return { lines, usedTokens: estimateTextTokens(lines.join("\n")), ids };
}

export interface ReaderStatementSectionOptions extends StandingStatementOptions {
  contextText?: string;
  tokenBudget?: number;
}

/**
 * What is known about the reader, rendered for a prompt outside a reading turn.
 * Strictly capped under `tokenBudget` (default 300 tokens) so non-reading turns
 * never dump an unbounded list of statements. Empty string when nothing is known.
 */
export function readerStatementSection(
  statements: readonly Statement[],
  opts: ReaderStatementSectionOptions = {},
): string {
  const tokenBudget = opts.tokenBudget ?? DEFAULT_READER_SECTION_TOKEN_BUDGET;
  const selected = selectStatementsForContext(statements, {
    ...opts,
    hasActiveMaterial: false,
    includeConcerns: true,
    allowUnanchoredKnown: true,
    maxProfile: DEFAULT_PROFILE_CAP,
    maxKnown: DEFAULT_KNOWN_CAP,
    maxConcern: DEFAULT_CONCERN_CAP,
  });

  const sections: { heading: readonly string[]; items: readonly Statement[] }[] = [
    {
      heading: [
        "What this reader has said about themselves, and what has been concluded from",
        "how they read (their own words first):",
      ],
      items: selected.profile,
    },
    {
      heading: ["What they already understand, and what they do not (their own words first):"],
      items: selected.known,
    },
    {
      heading: ["What they are keeping an eye on at the moment:"],
      items: selected.concern,
    },
  ];

  const out: string[] = [];
  for (const sec of sections) {
    if (sec.items.length === 0) continue;
    const currentTokens = out.length > 0 ? estimateTextTokens(out.join("\n")) + 1 : 0;
    const remaining = tokenBudget - currentTokens;
    if (remaining <= 0) break;
    const fitted = fitBlockWithinBudget(sec.heading, sec.items, remaining);
    if (fitted.lines.length === 0) continue;
    if (out.length > 0) out.push("");
    out.push(...fitted.lines);
  }
  return out.join("\n");
}
