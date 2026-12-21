// The memory paragraph of a reading turn's prompt: three blocks in a fixed
// order (docs/48, 消费侧).
//
//   1. the standing profile statements — what is held to be true about this
//      reader. Always there, because how they want things explained is
//      triggered by the act of explaining and has no wording in common with the
//      material, so nothing retrieves it. It does not wait for an anchor: it is
//      about the reader and not about what is on the desk (docs/61).
//   2. what is still open in this book, decided from the links (open-stuck.ts).
//   3. the observations retrieval brought back, minus the ones a standing
//      statement has already read.
//
// Blocks 2 and 3 are about material and print only where something anchors the
// retrieval. Block 3's second half is the observation tools' own paragraph,
// which rides wherever the tools do.
//
// Pure, and given the snapshot retrieval already built rather than doing any
// selecting of its own: what comes back is reading/lecture/stuck.ts's judgement
// and is not changed here.

import { estimateTextTokens } from "../../budget/estimate";
import {
  DEFAULT_ANALOGY_CAP,
  DEFAULT_ANCHOR_CAP,
  DEFAULT_CONTINUITY_CHAR_BUDGET,
  conceptAnchorsForBook,
  effectiveAnalogiesForBook,
  formatConceptAnchor,
  provisionalProgressByStuckId,
  relevantBookObservations,
  type ProvisionalProgress,
} from "../observations/continuity";
import { mentionedIds } from "../observations/links";
import { isRetractedStuckPoint, openStuckPoints } from "../observations/open-stuck";
import { observationPromptSection } from "../observations/select";
import type { Observation } from "../observations/types";
import { isObservationId } from "../statements/dates";
import {
  extractRelevanceTokens,
  fitStatementLineToBudget,
  formatStatementLine,
  relevanceOverlapCount,
  selectStatementsForContext,
} from "../statements/section";
import type { Statement } from "../statements/types";

// Strict default token caps (measured by `estimateTextTokens`) so the memory
// paragraph never balloons into an 8k-10k statement dump.
export const READING_MEMORY_TOKEN_BUDGET = 1500;
export const NON_READING_MEMORY_TOKEN_BUDGET = 300;

// Snapshot observation types that are NEVER suppressed by statement coverage:
// open/active stuck points, retell cannot-explain gaps, and reader corrections
// carry actionable details that broad statements never replace.
export const DEFAULT_PRESERVED_SNAPSHOT_TYPES: ReadonlySet<string> = new Set([
  "stuck-point",
  "cannot-explain",
  "correction",
]);

export interface MemorySectionInput {
  // Every statement there is. Superseded, contradicted, and concern statements
  // are excluded here, and the remainder is ranked and strictly budgeted.
  statements: readonly Statement[];
  // What the retrieval was anchored to, where something on the desk anchors it.
  // Absent with nothing to be anchored to — an empty desk, a talk being
  // rehearsed — and then only concise top preferences print (<= 300 tokens).
  anchor?: {
    // This topic's observations, whole — the open-stuck decision reads bodies.
    observations: readonly Observation[];
    // The book the conversation is in, which is what "still open" is scoped to.
    bookId: string;
    // The snapshot retrieval built for this turn (lectureObservationSnapshot):
    // one `- [type] summary (…, id m-…)` line per observation, some followed by
    // the observation's body.
    observationSnapshot: string;
    // Optional extra context (current question, marked passage, book title)
    // used to rank statements and open stuck points by relevance.
    contextText?: string;
  };
  // Whether the observation tools ride this turn, which decides whether the
  // block explains them. Independent of the anchor: the tools are the soul's and
  // are mounted wherever there is a topic to scope them to.
  hasObservationTools: boolean;
  // Optional explicit token budget override (defaults to 1,500 for anchored
  // reading/retell turns and 300 for non-reading / door turns).
  tokenBudget?: number;
  // Optional extra context text for statement relevance ranking.
  contextText?: string;
  // Optional reference day "YYYY-MM-DD" for deterministic staleness checks.
  asOfDay?: string;
}

// The paragraph, and the ids it put in front of the reader. Both from one pass,
// because the usage log's line is a claim about what was actually printed
// (docs/48): a second walk to collect the ids could answer for a paragraph that
// is not this one.
export interface MemorySectionResult {
  text: string;
  // Statement and observation ids, in the order they print, deduplicated.
  shown: readonly string[];
}

export interface DropCoveredOptions {
  /** Observation ids that must NOT be hidden even if present in `covered`
   *  (e.g. open stuck points, current-book / current-annotation hits). */
  preserveIds?: ReadonlySet<string>;
  /** Snapshot observation types that are never hidden by coverage.
   *  Defaults to `DEFAULT_PRESERVED_SNAPSHOT_TYPES`. */
  preserveTypes?: ReadonlySet<string>;
}

interface SnapshotEntry {
  type: string | null;
  id: string | null;
  head: string;
  bodyLines: string[];
  raw: string;
  hasBody: boolean;
}

// The head of one snapshot entry (memory/observations/files.ts). Matched rather
// than any line starting with "- " because a body carried under an entry is
// markdown and can hold a bullet list of its own.
const ENTRY_HEAD = /^- \[([a-z-]+)\] /;

function parseSnapshotEntries(snapshot: string): {
  entries: SnapshotEntry[];
  usesBlankSeparator: boolean;
} {
  const trimmed = snapshot.trim();
  if (!trimmed) return { entries: [], usesBlankSeparator: false };
  const lines = trimmed.split("\n");
  const entries: SnapshotEntry[] = [];
  let current: { type: string | null; head: string; bodyLines: string[] } | null = null;
  let usesBlankSeparator = false;

  const flush = () => {
    if (!current) return;
    const bodyLines = [...current.bodyLines];
    while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1].trim() === "") {
      bodyLines.pop();
      usesBlankSeparator = true;
    }
    const raw =
      bodyLines.length > 0 ? `${current.head}\n${bodyLines.join("\n")}` : current.head;
    const ids = mentionedIds(current.head);
    entries.push({
      type: current.type,
      id: ids[0] ?? null,
      head: current.head,
      bodyLines,
      raw,
      hasBody: bodyLines.some((l) => l.trim() !== ""),
    });
    current = null;
  };

  for (const line of lines) {
    const match = ENTRY_HEAD.exec(line);
    if (match) {
      flush();
      current = { type: match[1], head: line, bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(line);
    } else if (line.trim() !== "") {
      // Preserve any non-entry line as a standalone passthrough block.
      entries.push({
        type: null,
        id: mentionedIds(line)[0] ?? null,
        head: line,
        bodyLines: [],
        raw: line,
        hasBody: false,
      });
    }
  }
  flush();
  return { entries, usesBlankSeparator };
}

function joinSnapshotEntries(entries: readonly SnapshotEntry[], usesBlankSeparator: boolean): string {
  if (entries.length === 0) return "";
  const sep = usesBlankSeparator || entries.some((e) => e.hasBody) ? "\n\n" : "\n";
  return entries.map((e) => e.raw).join(sep);
}

// Drop genuinely redundant snapshot entries covered by a printed `known`
// statement, while NEVER blacking out open stuck points, cannot-explain gaps
// (including in Retell), corrections, or protected current-book/mark entries.
export function dropCoveredObservations(
  snapshot: string,
  covered: ReadonlySet<string>,
  opts: DropCoveredOptions = {},
): string {
  if (snapshot === "" || covered.size === 0) return snapshot;
  const preserveIds = opts.preserveIds ?? new Set<string>();
  const preserveTypes = opts.preserveTypes ?? DEFAULT_PRESERVED_SNAPSHOT_TYPES;
  const { entries, usesBlankSeparator } = parseSnapshotEntries(snapshot);
  if (entries.length === 0) return snapshot;

  const kept: SnapshotEntry[] = [];
  for (const entry of entries) {
    const ids = mentionedIds(entry.head);
    const isCovered = ids.some((id) => covered.has(id));
    const isProtected =
      (entry.type !== null && preserveTypes.has(entry.type)) ||
      ids.some((id) => preserveIds.has(id));
    if (isCovered && !isProtected) continue;
    kept.push(entry);
  }
  return joinSnapshotEntries(kept, usesBlankSeparator);
}

export function memorySectionWithIds(input: MemorySectionInput): MemorySectionResult {
  const anchor = input.anchor;
  const budget =
    input.tokenBudget ?? (anchor ? READING_MEMORY_TOKEN_BUDGET : NON_READING_MEMORY_TOKEN_BUDGET);

  // Non-reading / door turn: keep concise top preferences and compact tool note,
  // strictly capped under `budget` (default 300 tokens).
  if (!anchor) {
    const toolText = input.hasObservationTools
      ? observationPromptSection("", true, { compact: true })
      : "";
    const toolTokens = toolText ? estimateTextTokens(toolText) : 0;
    const sepTokens = toolText ? 2 : 0;
    const stmtBudget = Math.max(0, budget - toolTokens - sepTokens);
    const profile = profileBlock(input.statements, {
      hasActiveMaterial: false,
      contextText: input.contextText,
      asOfDay: input.asOfDay,
      tokenBudget: stmtBudget,
      maxProfile: 5,
      maxKnown: 0,
    });
    const text = [profile.text, toolText].filter((b) => b !== "").join("\n\n");
    return {
      text,
      shown: [...profile.ids],
    };
  }

  // Retracted/misattributed stuck-points (AI recognized it misread the formula):
  // excluded both from open stuck points and as sole positive profile evidence.
  const retractedIds = new Set<string>();
  for (const o of anchor.observations) {
    if (isRetractedStuckPoint(o)) retractedIds.add(o.id);
  }

  const openAll = openStuckPoints(anchor.observations, anchor.bookId);
  const progress = provisionalProgressByStuckId(anchor.observations, anchor.bookId);

  const currentBookObs = anchor.bookId
    ? anchor.observations.filter((o) => o.bookId === anchor.bookId)
    : [];
  const rawSnap = parseSnapshotEntries(anchor.observationSnapshot);
  const relevantObsIds = new Set<string>([
    ...currentBookObs.map((o) => o.id),
    ...openAll.map((o) => o.id),
    ...rawSnap.entries.map((e) => e.id).filter((id): id is string => id !== null),
  ]);

  const contextParts: string[] = [];
  if (input.contextText) contextParts.push(input.contextText);
  if (anchor.contextText) contextParts.push(anchor.contextText);
  if (anchor.observationSnapshot) contextParts.push(anchor.observationSnapshot);
  for (const o of openAll.slice(0, 12)) contextParts.push(o.summary);
  for (const o of currentBookObs.slice(0, 12)) contextParts.push(o.summary);
  const contextText = contextParts.join("\n");

  // Reserve room for observation tool / stuck-recovery guidance so the total
  // assembled section stays strictly inside `budget` (default 1,500 tokens).
  const baseObsGuidance = observationPromptSection("", input.hasObservationTools);
  const baseGuidanceTokens = baseObsGuidance ? estimateTextTokens(baseObsGuidance) : 0;
  const contentBudget = Math.max(0, budget - baseGuidanceTokens);

  // Block 1: Concise stable profile preferences + context-relevant `known`.
  const stmtBudget = Math.min(380, Math.floor(contentBudget * 0.32));
  const profile = profileBlock(input.statements, {
    hasActiveMaterial: true,
    contextText,
    relevantObservationIds: relevantObsIds,
    invalidEvidenceIds: retractedIds,
    asOfDay: input.asOfDay,
    tokenBudget: stmtBudget,
    maxProfile: 6,
    maxKnown: 4,
  });

  // Coverage is computed ONLY from uncontradicted `known` statements that were
  // actually printed in Block 1 — NEVER from broad `profile` statements and
  // NEVER hiding open stuck points, cannot-explain, corrections, or current-book
  // observations.
  const promptCovered = new Set<string>();
  for (const s of profile.statements) {
    if (s.kind !== "known" || s.supersededBy || (s.contradictedBy?.length ?? 0) > 0) continue;
    for (const ev of s.evidence ?? []) {
      if (isObservationId(ev)) promptCovered.add(ev);
    }
  }
  const preserveIds = new Set<string>([
    ...openAll.map((o) => o.id),
    ...currentBookObs.map((o) => o.id),
  ]);
  const rescuedSnapshotText = dropCoveredObservations(anchor.observationSnapshot, promptCovered, {
    preserveIds,
  });
  const rescuedSnap = parseSnapshotEntries(rescuedSnapshotText);

  // Deduplicate observations appearing in both `openAll` and `rescuedSnap` so
  // no observation id is ever shown twice across blocks:
  // - If snapshot carries a full body and openBlock has no extra provisional
  //   progress to attach, keep the richer snapshot entry and omit from openBlock.
  // - Otherwise keep it in openBlock and drop the duplicate from snapshot.
  const openIdSet = new Set(openAll.map((o) => o.id));
  const snapWithBodyIds = new Set(
    rescuedSnap.entries
      .filter((e) => e.id !== null && e.hasBody && !progress.has(e.id))
      .map((e) => e.id as string),
  );
  const openCandidates = openAll.filter((o) => !snapWithBodyIds.has(o.id));
  const snapCandidates = rescuedSnap.entries.filter(
    (e) => e.id === null || !openIdSet.has(e.id) || snapWithBodyIds.has(e.id),
  );

  // Remaining budget after Block 1.
  const afterProfile = Math.max(0, contentBudget - estimateTextTokens(profile.text));

  // Block 2: Open stuck points, capped under an explicit sub-budget.
  const openBudget = Math.min(360, Math.floor(afterProfile * 0.42));
  const open = openBlock(openCandidates, progress, openBudget, contextText);

  const afterOpen = Math.max(
    0,
    contentBudget -
      estimateTextTokens([profile.text, open.text].filter(Boolean).join("\n\n")),
  );

  // Block 3: Relevant book continuity (working analogies + scoped concept anchors).
  const activeIds = new Set<string>([
    ...open.ids,
    ...snapCandidates.map((e) => e.id).filter((id): id is string => id !== null),
  ]);
  const contBudget = Math.min(240, Math.floor(afterOpen * 0.35));
  const continuity = continuityBlock(anchor.observations, anchor.bookId, activeIds, contBudget);

  // Block 4: Snapshot entries + observation guidance, strictly fitted so the
  // entire memory section stays <= `budget` tokens.
  const prefixBlocks = [profile.text, open.text, continuity.text].filter((b) => b !== "");
  const fittedSnap = fitSnapshotToBudget(
    snapCandidates,
    rescuedSnap.usesBlankSeparator,
    prefixBlocks,
    input.hasObservationTools,
    budget,
  );

  const obsBlock = observationPromptSection(fittedSnap.text, input.hasObservationTools);
  const blocks = [...prefixBlocks, obsBlock].filter((b) => b !== "");

  // Collect deduplicated shown ids in exact print order from structured items.
  const shown: string[] = [];
  const seenShown = new Set<string>();
  const pushIds = (ids: readonly string[]) => {
    for (const id of ids) {
      if (seenShown.has(id)) continue;
      seenShown.add(id);
      shown.push(id);
    }
  };
  pushIds(profile.ids);
  pushIds(open.ids);
  pushIds(continuity.ids);
  pushIds(fittedSnap.ids);

  return {
    text: blocks.join("\n\n"),
    shown,
  };
}

export function memorySection(input: MemorySectionInput): string {
  return memorySectionWithIds(input).text;
}

// A block and what it named. Empty both ways: a block that prints nothing shows
// nothing.
interface Block {
  text: string;
  ids: readonly string[];
}

interface ProfileBlockResult extends Block {
  statements: readonly Statement[];
}

const EMPTY_BLOCK: Block = { text: "", ids: [] };
const EMPTY_PROFILE_BLOCK: ProfileBlockResult = { text: "", ids: [], statements: [] };

const PROFILE_HEADER = [
  "What is known about this reader — what they have said about themselves first,",
  "then what has been concluded from how they read:",
];

const PROFILE_FOOTER = [
  "",
  "Pitch your explanations to these: match the depth to the background they state,",
  "explain things the way they have asked to have them explained — on every answer,",
  "without their asking again — and connect to an interest only where it is",
  "actually relevant.",
];

interface ProfileBlockOptions {
  hasActiveMaterial: boolean;
  contextText?: string;
  relevantObservationIds?: ReadonlySet<string>;
  invalidEvidenceIds?: ReadonlySet<string>;
  asOfDay?: string;
  tokenBudget: number;
  maxProfile: number;
  maxKnown: number;
}

// The reader's own statements before the concluded ones, profile before known
// within each author — ranked by relevance/stability and strictly bounded by
// `tokenBudget`.
function profileBlock(
  statements: readonly Statement[],
  opts: ProfileBlockOptions,
): ProfileBlockResult {
  const selected = selectStatementsForContext(statements, {
    hasActiveMaterial: opts.hasActiveMaterial,
    contextText: opts.contextText,
    relevantObservationIds: opts.relevantObservationIds,
    invalidEvidenceIds: opts.invalidEvidenceIds,
    asOfDay: opts.asOfDay,
    maxProfile: opts.maxProfile,
    maxKnown: opts.maxKnown,
    includeConcerns: false,
    allowUnanchoredKnown: false,
  });
  const combined = [...selected.profile, ...selected.known];
  if (combined.length === 0) return EMPTY_PROFILE_BLOCK;

  const byKind = (list: Statement[]) => [
    ...list.filter((s) => s.kind === "profile"),
    ...list.filter((s) => s.kind === "known"),
  ];
  const canonicalOrder = (list: readonly Statement[]): Statement[] => [
    ...byKind(list.filter((s) => s.author === "reader")),
    ...byKind(list.filter((s) => s.author !== "reader")),
  ];

  const buildText = (list: readonly Statement[], overrides?: ReadonlyMap<string, string>) =>
    [
      ...PROFILE_HEADER,
      ...list.map((s) => overrides?.get(s.id) ?? formatStatementLine(s)),
      ...PROFILE_FOOTER,
    ].join("\n");

  const keptStatements: Statement[] = [];
  const lineOverrides = new Map<string, string>();
  const tryAdd = (s: Statement, cap: number): boolean => {
    const candidate = [...keptStatements, s];
    if (estimateTextTokens(buildText(candidate, lineOverrides)) <= cap) {
      keptStatements.push(s);
      return true;
    }
    return false;
  };

  // When both profile and context-relevant known statements are present, reserve
  // a slice of `tokenBudget` for relevant `known` so long preferences never
  // starve out page-relevant knowledge. Any unused profile budget rolls over.
  const hasKnown = selected.known.length > 0;
  const scaffoldTokens = estimateTextTokens(buildText([]));
  const usable = Math.max(0, opts.tokenBudget - scaffoldTokens);
  const profileCap = hasKnown
    ? scaffoldTokens + Math.floor(usable * 0.65)
    : opts.tokenBudget;

  for (const s of selected.profile) {
    if (tryAdd(s, profileCap)) continue;
    if (keptStatements.length === 0) {
      const allowance = opts.tokenBudget - scaffoldTokens - 1;
      const trimmed = fitStatementLineToBudget(s, allowance);
      if (trimmed) {
        lineOverrides.set(s.id, trimmed);
        if (estimateTextTokens(buildText([s], lineOverrides)) <= opts.tokenBudget) {
          keptStatements.push(s);
        } else {
          lineOverrides.delete(s.id);
        }
      }
    }
  }

  for (const s of selected.known) {
    if (tryAdd(s, opts.tokenBudget)) continue;
    if (keptStatements.length === 0) {
      const allowance = opts.tokenBudget - scaffoldTokens - 1;
      const trimmed = fitStatementLineToBudget(s, allowance);
      if (trimmed) {
        lineOverrides.set(s.id, trimmed);
        if (estimateTextTokens(buildText([s], lineOverrides)) <= opts.tokenBudget) {
          keptStatements.push(s);
        } else {
          lineOverrides.delete(s.id);
        }
      }
    }
  }

  if (keptStatements.length === 0) return EMPTY_PROFILE_BLOCK;
  const ordered = canonicalOrder(keptStatements);
  return {
    text: buildText(ordered, lineOverrides),
    ids: ordered.map((s) => s.id),
    statements: ordered,
  };
}

const OPEN_HEADER = [
  "Still open in this book — stuck points nothing has recorded this reader getting",
  "past yet:",
];

const OPEN_FOOTER = [
  "",
  "A stuck point closes only on the reader's own words: a correct restatement",
  "(reader-recalled-one-relation, gaps in `unverified`) or use on a new case",
  "(verified-transfer), recorded with `resolves`. Never on explained-to-reader or",
  'reader-said-understood ("懂了" / formula parroting). Check where they are',
  "before re-explaining an open point.",
];

// What this book has left open. Summaries only — bounded by `tokenBudget` so
// a book with dozens of historical stuck points never blows the prompt budget.
function openBlock(
  open: readonly Observation[],
  progress: ReadonlyMap<string, ProvisionalProgress>,
  tokenBudget: number,
  contextText: string,
): Block {
  if (open.length === 0 || tokenBudget <= 0) return EMPTY_BLOCK;

  // When there are many open stuck points, surface context-matching ones first
  // while keeping input order (newest first) among ties.
  let ranked = [...open];
  if (open.length > 4 && contextText) {
    const tokens = extractRelevanceTokens(contextText);
    if (tokens.size > 0) {
      ranked = open
        .map((o, idx) => ({ o, idx, score: relevanceOverlapCount(`${o.summary}\n${o.body}`, tokens) }))
        .sort((a, b) => b.score - a.score || a.idx - b.idx)
        .map((x) => x.o);
    }
  }

  const formatLine = (o: Observation): string => {
    const p = progress.get(o.id);
    if (!p) return `- ${o.summary.trim()} (id ${o.id})`;
    const parts = [p.mastery, p.summary];
    if (p.unverified) parts.push(`unverified: ${p.unverified}`);
    return `- ${o.summary.trim()} (id ${o.id}) [provisional: ${parts.join("; ")}]`;
  };

  const buildText = (lines: readonly string[]) =>
    [...OPEN_HEADER, ...lines, ...OPEN_FOOTER].join("\n");

  const keptLines: string[] = [];
  const keptIds: string[] = [];
  for (const o of ranked) {
    const line = formatLine(o);
    const candidate = buildText([...keptLines, line]);
    if (estimateTextTokens(candidate) <= tokenBudget) {
      keptLines.push(line);
      keptIds.push(o.id);
    } else if (keptLines.length === 0) {
      // Keep at least one open stuck point when the scaffold + basic line fits.
      const basic = `- ${o.summary.trim()} (id ${o.id})`;
      if (estimateTextTokens(buildText([basic])) <= tokenBudget) {
        keptLines.push(basic);
        keptIds.push(o.id);
      }
      break;
    } else {
      break;
    }
  }

  if (keptIds.length === 0) return EMPTY_BLOCK;
  return { text: buildText(keptLines), ids: keptIds };
}

// Cross-thread continuity for the book in hand: tightly capped to observations
// relevant to this turn (open stuck points, their provisional progress, or the
// turn's retrieved snapshot) and bounded by both DEFAULT_CONTINUITY_CHAR_BUDGET
// and `tokenBudget` so continuity never bloats the prompt with unrelated anchors.
function continuityBlock(
  observations: readonly Observation[],
  bookId: string,
  activeIds: ReadonlySet<string>,
  tokenBudget: number,
): Block {
  if (tokenBudget <= 0) return EMPTY_BLOCK;
  const relevant = relevantBookObservations(observations, bookId, activeIds);
  if (relevant.length === 0) return EMPTY_BLOCK;
  const analogies = effectiveAnalogiesForBook(relevant, bookId, DEFAULT_ANALOGY_CAP);
  const anchors = conceptAnchorsForBook(relevant, bookId, DEFAULT_ANCHOR_CAP);
  if (analogies.length === 0 && anchors.length === 0) return EMPTY_BLOCK;

  const lines: string[] = [];
  const ids: string[] = [];
  const seenIds = new Set<string>();
  let usedChars = 0;

  const canPush = (nextLines: readonly string[], addedChars: number): boolean => {
    if (lines.length > 0 && usedChars + addedChars > DEFAULT_CONTINUITY_CHAR_BUDGET) return false;
    return estimateTextTokens(nextLines.join("\n")) <= tokenBudget;
  };

  const pushLine = (line: string, obsId?: string): boolean => {
    const cost = line.length + 1;
    if (!canPush([...lines, line], cost)) return false;
    lines.push(line);
    usedChars += cost;
    if (obsId && !seenIds.has(obsId)) {
      seenIds.add(obsId);
      ids.push(obsId);
    }
    return true;
  };

  if (analogies.length > 0) {
    // The boundary steers how the analogy is used; it is not text for the reply,
    // which otherwise tends to grow a closing "boundary" paragraph.
    const head =
      "Working analogies (don't stretch one past its boundary; no need to restate it to the reader):";
    const first = `- ${analogies[0].analogy} | Boundary: ${analogies[0].boundary} (id ${analogies[0].observationId})`;
    if (canPush([...lines, head, first], head.length + first.length + 2)) {
      pushLine(head);
      for (const a of analogies) {
        if (!pushLine(`- ${a.analogy} | Boundary: ${a.boundary} (id ${a.observationId})`, a.observationId)) {
          break;
        }
      }
    }
  }
  if (anchors.length > 0) {
    const head = "Key concept/symbol roles (this book):";
    const first = `- ${formatConceptAnchor(anchors[0].anchor)} (id ${anchors[0].observationId})`;
    const sep = lines.length > 0 ? [""] : [];
    const sepCost = lines.length > 0 ? 1 : 0;
    if (canPush([...lines, ...sep, head, first], sepCost + head.length + first.length + 2)) {
      if (lines.length > 0) {
        lines.push("");
        usedChars += 1;
      }
      pushLine(head);
      for (const item of anchors) {
        if (!pushLine(`- ${formatConceptAnchor(item.anchor)} (id ${item.observationId})`, item.observationId)) {
          break;
        }
      }
    }
  }
  if (ids.length === 0) return EMPTY_BLOCK;
  return { text: lines.join("\n"), ids };
}

function truncateBodyToFit(
  entry: SnapshotEntry,
  kept: readonly SnapshotEntry[],
  usesBlankSeparator: boolean,
  prefixBlocks: readonly string[],
  hasTools: boolean,
  totalBudget: number,
): SnapshotEntry | null {
  const fitsWith = (candidate: SnapshotEntry): boolean => {
    const snapText = joinSnapshotEntries([...kept, candidate], usesBlankSeparator);
    const obsBlock = observationPromptSection(snapText, hasTools);
    const full = [...prefixBlocks, obsBlock].filter((b) => b !== "").join("\n\n");
    return estimateTextTokens(full) <= totalBudget;
  };

  if (fitsWith(entry)) return entry;

  // Try keeping a compact body excerpt when the full body overflows.
  if (entry.hasBody) {
    const flatBody = entry.bodyLines.join("\n").trim();
    if (flatBody.length > 40) {
      let lo = 24;
      let hi = Math.min(flatBody.length - 1, 240);
      let best: SnapshotEntry | null = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const snippet = `${flatBody.slice(0, mid).trimEnd()}…`;
        const candidate: SnapshotEntry = {
          ...entry,
          bodyLines: [snippet],
          raw: `${entry.head}\n${snippet}`,
          hasBody: true,
        };
        if (fitsWith(candidate)) {
          best = candidate;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (best) return best;
    }
    // Fall back to the one-line summary head if the body cannot fit at all.
    const headOnly: SnapshotEntry = {
      ...entry,
      bodyLines: [],
      raw: entry.head,
      hasBody: false,
    };
    if (fitsWith(headOnly)) return headOnly;
  }

  return null;
}

function fitSnapshotToBudget(
  entries: readonly SnapshotEntry[],
  usesBlankSeparator: boolean,
  prefixBlocks: readonly string[],
  hasTools: boolean,
  totalBudget: number,
): { text: string; ids: string[] } {
  if (entries.length === 0) return { text: "", ids: [] };
  const kept: SnapshotEntry[] = [];
  const ids: string[] = [];

  for (const entry of entries) {
    const fitted = truncateBodyToFit(
      entry,
      kept,
      usesBlankSeparator,
      prefixBlocks,
      hasTools,
      totalBudget,
    );
    if (!fitted) continue;
    kept.push(fitted);
    if (fitted.id) ids.push(fitted.id);
  }
  return {
    text: joinSnapshotEntries(kept, usesBlankSeparator),
    ids,
  };
}
