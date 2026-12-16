// Cross-thread, book-scoped concept continuity and effective-analogy recall.
// Pure helpers over a topic's observations so every reading turn on a book
// reconnects adjacent pages seamlessly without re-explaining from scratch,
// over-generalizing past an analogy's validity boundary, or bloating prompts.

import { mentionedIds } from "./links";
import { openStuckPoints } from "./open-stuck";
import type { ConceptAnchor, MasteryEvidenceLevel, Observation } from "./types";

export interface EffectiveAnalogy {
  analogy: string;
  boundary: string;
  observationId: string;
  updated: string;
}

export interface BookConceptAnchor {
  anchor: ConceptAnchor;
  observationId: string;
  updated: string;
}

export interface ProvisionalProgress {
  stuckId: string;
  observationId: string;
  mastery: MasteryEvidenceLevel;
  summary: string;
  unverified?: string;
  updated: string;
}

// Tight defaults so continuity stays bounded on top of the memory section.
export const DEFAULT_ANALOGY_CAP = 2;
export const DEFAULT_ANCHOR_CAP = 4;
export const DEFAULT_CONTINUITY_CHAR_BUDGET = 600;

function newestFirst(a: Observation, b: Observation): number {
  return b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id);
}

// Effective analogies that worked for this reader in `bookId`, ALWAYS paired
// with their explicit validity boundary. Entries lacking a boundary are never
// surfaced here so unbounded low-dim analogies cannot leak across threads.
export function effectiveAnalogiesForBook(
  observations: readonly Observation[],
  bookId: string,
  limit = DEFAULT_ANALOGY_CAP,
): EffectiveAnalogy[] {
  if (!bookId || limit <= 0) return [];
  const out: EffectiveAnalogy[] = [];
  const seen = new Set<string>();
  const sorted = [...observations].filter((o) => o.bookId === bookId).sort(newestFirst);
  for (const o of sorted) {
    const analogy = o.analogy?.trim() ?? "";
    const boundary = o.analogyBoundary?.trim() ?? "";
    if (!analogy || !boundary) continue;
    const key = analogy.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ analogy, boundary, observationId: o.id, updated: o.updated });
    if (out.length >= limit) break;
  }
  return out;
}

// Case-preserving, scope-aware identity key for concept anchors:
// - Math symbols preserve exact case so `U` (matrix) and `u` (vector) stay
//   distinct, and scope by object + source so distinct chapter notations coexist.
// - Paper anchors key on aspect + label + optional source.
function anchorKey(anchor: ConceptAnchor): string {
  const scope = anchor.source?.trim().toLowerCase() ?? "";
  if (anchor.kind === "math") {
    return `math:${anchor.symbol.trim()}:${anchor.object.trim().toLowerCase()}:${scope}`;
  }
  return `paper:${anchor.aspect}:${anchor.label.trim().toLowerCase()}:${scope}`;
}

// Book-scoped key symbol/object role anchors (math books) and structured paper
// anchors (problem, assumption, method, evidence, limitation), newest-first and
// deduplicated by scoped identity so distinct symbols/notations coexist.
export function conceptAnchorsForBook(
  observations: readonly Observation[],
  bookId: string,
  limit = DEFAULT_ANCHOR_CAP,
): BookConceptAnchor[] {
  if (!bookId || limit <= 0) return [];
  const out: BookConceptAnchor[] = [];
  const seen = new Set<string>();
  const sorted = [...observations].filter((o) => o.bookId === bookId).sort(newestFirst);
  for (const o of sorted) {
    if (!o.conceptAnchors || o.conceptAnchors.length === 0) continue;
    for (const anchor of o.conceptAnchors) {
      const key = anchorKey(anchor);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ anchor, observationId: o.id, updated: o.updated });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function formatConceptAnchor(anchor: ConceptAnchor): string {
  const source = anchor.source ? ` (${anchor.source})` : "";
  if (anchor.kind === "math") {
    return `${anchor.symbol} — ${anchor.object}; role: ${anchor.role}${source}`;
  }
  return `[${anchor.aspect}] ${anchor.label}: ${anchor.detail}${source}`;
}

// Observations in `bookId` that are directly relevant to the current turn:
// those in `activeIds` (open stuck points, their provisional progress, or the
// turn's retrieved snapshot) or referencing one of them. Keeps continuity
// injection strictly relevant instead of dumping every anchor in the book.
export function relevantBookObservations(
  observations: readonly Observation[],
  bookId: string,
  activeIds: ReadonlySet<string>,
): Observation[] {
  if (!bookId || activeIds.size === 0) return [];
  return observations.filter((o) => {
    if (o.bookId !== bookId) return false;
    if (activeIds.has(o.id)) return true;
    return mentionedIds(o.body, o.id).some((ref) => activeIds.has(ref));
  });
}

// For each open stuck point of `bookId`, find the newest provisional/partial
// progress observation (e.g. `reader-recalled-one-relation` or an observation
// recording `unverified` work) that references it by id on or after the day the
// stuck point was created.
export function provisionalProgressByStuckId(
  observations: readonly Observation[],
  bookId: string,
): Map<string, ProvisionalProgress> {
  const out = new Map<string, ProvisionalProgress>();
  const open = openStuckPoints(observations, bookId);
  if (open.length === 0) return out;
  const openById = new Map(open.map((s) => [s.id, s]));

  const sorted = [...observations].sort(newestFirst);
  for (const o of sorted) {
    if (o.type === "stuck-point") continue;
    const mastery = o.mastery;
    const isProvisional =
      mastery === "reader-recalled-one-relation" ||
      mastery === "reader-said-understood" ||
      mastery === "explained-to-reader" ||
      Boolean(o.unverified?.trim());
    if (!isProvisional) continue;

    for (const ref of mentionedIds(o.body, o.id)) {
      const stuck = openById.get(ref);
      if (!stuck) continue;
      if (o.created < stuck.created) continue;
      if (out.has(stuck.id)) continue;
      out.set(stuck.id, {
        stuckId: stuck.id,
        observationId: o.id,
        mastery: mastery ?? "reader-recalled-one-relation",
        summary: o.summary.trim(),
        ...(o.unverified?.trim() ? { unverified: o.unverified.trim() } : {}),
        updated: o.updated,
      });
    }
  }
  return out;
}
