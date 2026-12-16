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

import {
  DEFAULT_ANALOGY_CAP,
  DEFAULT_ANCHOR_CAP,
  DEFAULT_CONTINUITY_CHAR_BUDGET,
  conceptAnchorsForBook,
  effectiveAnalogiesForBook,
  formatConceptAnchor,
  provisionalProgressByStuckId,
  relevantBookObservations,
} from "../observations/continuity";
import { mentionedIds } from "../observations/links";
import { openStuckPoints } from "../observations/open-stuck";
import { observationPromptSection } from "../observations/select";
import type { Observation } from "../observations/types";
import { coveredObservationIds } from "../statements/links";
import { formatStatementLine } from "../statements/section";
import type { Statement } from "../statements/types";

export interface MemorySectionInput {
  // Every statement there is. Superseded ones and concerns are dropped here:
  // a concern is what the reader is watching for, whose consumers are the info
  // triage and the nightly pass, and it is not what this conversation is.
  statements: readonly Statement[];
  // What the retrieval was anchored to, where something on the desk anchors it.
  // Absent with nothing to be anchored to — an empty desk, a talk being
  // rehearsed — and then only the profile prints: it is about the reader, and
  // the other two blocks are about material there is none of.
  anchor?: {
    // This topic's observations, whole — the open-stuck decision reads bodies.
    observations: readonly Observation[];
    // The book the conversation is in, which is what "still open" is scoped to.
    bookId: string;
    // The snapshot retrieval built for this turn (lectureObservationSnapshot):
    // one `- [type] summary (…, id m-…)` line per observation, some followed by
    // the observation's body.
    observationSnapshot: string;
  };
  // Whether the observation tools ride this turn, which decides whether the
  // block explains them. Independent of the anchor: the tools are the soul's and
  // are mounted wherever there is a topic to scope them to.
  hasObservationTools: boolean;
}

// The paragraph, and the ids it put in front of the reader. Both from one pass,
// because the usage log's line is a claim about what was actually printed
// (docs/48): a second walk to collect the ids could answer for a paragraph that
// is not this one.
export interface MemorySectionResult {
  text: string;
  // Statement and observation ids, in the order they print. The snapshot's are
  // the entries that survived the covered-drop, which is what the model sees.
  shown: readonly string[];
}

export function memorySectionWithIds(input: MemorySectionInput): MemorySectionResult {
  const covered = coveredObservationIds(input.statements);
  const anchor = input.anchor;
  const profile = profileBlock(input.statements);
  const open = anchor ? openBlock(anchor.observations, anchor.bookId) : EMPTY_BLOCK;
  const snapshot = anchor ? dropCoveredObservations(anchor.observationSnapshot, covered) : "";
  const snapIds = snapshotIds(snapshot);
  const activeIds = new Set<string>([...open.ids, ...snapIds]);
  const continuity = anchor
    ? continuityBlock(anchor.observations, anchor.bookId, activeIds)
    : EMPTY_BLOCK;
  const blocks = [
    profile.text,
    open.text,
    continuity.text,
    observationPromptSection(snapshot, input.hasObservationTools),
  ];
  const openSet = new Set(open.ids);
  const continuityOnlyIds = continuity.ids.filter((id) => !openSet.has(id));
  return {
    text: blocks.filter((b) => b !== "").join("\n\n"),
    shown: [...profile.ids, ...open.ids, ...continuityOnlyIds, ...snapIds],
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

const EMPTY_BLOCK: Block = { text: "", ids: [] };

// The reader's own statements before the concluded ones, each keeping the order
// it was handed in. Not because one is truer: they are not equally revisable —
// what the reader said about themselves is theirs to take back, what was
// concluded is a reading of their behaviour — and the model acts on the first
// thing it reads.
//
// Every line carries its id so the model can name one when it acts on it, and
// so the reader can be told which line to argue with.
//
// Known statements (what they understand or do not, docs/info/91) ride the same
// block after the profile lines of each author: until retrieval exists (docs/48
// 消费侧) this is the one place a chat turn sees them.
function profileBlock(statements: readonly Statement[]): Block {
  const standing = statements.filter(
    (s) => (s.kind === "profile" || s.kind === "known") && !s.supersededBy && s.text.trim() !== "",
  );
  if (standing.length === 0) return EMPTY_BLOCK;
  const byKind = (list: Statement[]) => [
    ...list.filter((s) => s.kind === "profile"),
    ...list.filter((s) => s.kind === "known"),
  ];
  const ordered = [
    ...byKind(standing.filter((s) => s.author === "reader")),
    ...byKind(standing.filter((s) => s.author !== "reader")),
  ];
  return {
    text: [
      "What is known about this reader — what they have said about themselves first,",
      "then what has been concluded from how they read:",
      ...ordered.map(formatStatementLine),
      "",
      "Pitch your explanations to these: match the depth to the background they state,",
      "explain things the way they have asked to have them explained, and connect to an",
      "interest only where it is actually relevant.",
    ].join("\n"),
    ids: ordered.map((s) => s.id),
  };
}

// What this book has left open. Summaries only — the body is a tool call away,
// and this block is a list of what to watch for rather than the material.
function openBlock(observations: readonly Observation[], bookId: string): Block {
  const open = openStuckPoints(observations, bookId);
  if (open.length === 0) return EMPTY_BLOCK;
  const progress = provisionalProgressByStuckId(observations, bookId);
  const lines = open.map((o) => {
    const p = progress.get(o.id);
    if (!p) return `- ${o.summary.trim()} (id ${o.id})`;
    const parts = [p.mastery, p.summary];
    if (p.unverified) parts.push(`unverified: ${p.unverified}`);
    return `- ${o.summary.trim()} (id ${o.id}) [provisional: ${parts.join("; ")}]`;
  });
  const text = [
    "Still open in this book — stuck points nothing has recorded this reader getting",
    "past yet:",
    ...lines,
    "",
    "Mastery closes ONLY on verified-transfer (applied on a new case), never on",
    'explained-to-reader or reader-said-understood ("懂了" / formula parroting).',
    "Record reader-recalled-one-relation as provisional with `unverified`, and check",
    "where they are before re-explaining an open point.",
  ].join("\n");
  return { text, ids: open.map((o) => o.id) };
}

// Cross-thread continuity for the book in hand: tightly capped to observations
// relevant to this turn (open stuck points, their provisional progress, or the
// turn's retrieved snapshot) and bounded by DEFAULT_CONTINUITY_CHAR_BUDGET so
// continuity never bloats the prompt with unrelated anchors.
function continuityBlock(
  observations: readonly Observation[],
  bookId: string,
  activeIds: ReadonlySet<string>,
): Block {
  const relevant = relevantBookObservations(observations, bookId, activeIds);
  if (relevant.length === 0) return EMPTY_BLOCK;
  const analogies = effectiveAnalogiesForBook(relevant, bookId, DEFAULT_ANALOGY_CAP);
  const anchors = conceptAnchorsForBook(relevant, bookId, DEFAULT_ANCHOR_CAP);
  if (analogies.length === 0 && anchors.length === 0) return EMPTY_BLOCK;

  const lines: string[] = [];
  const ids: string[] = [];
  const seenIds = new Set<string>();
  let used = 0;
  const pushLine = (line: string, obsId?: string): boolean => {
    const cost = line.length + 1;
    if (lines.length > 0 && used + cost > DEFAULT_CONTINUITY_CHAR_BUDGET) return false;
    lines.push(line);
    used += cost;
    if (obsId && !seenIds.has(obsId)) {
      seenIds.add(obsId);
      ids.push(obsId);
    }
    return true;
  };

  if (analogies.length > 0) {
    const head = "Working analogies (keep each boundary intact):";
    const first = `- ${analogies[0].analogy} | Boundary: ${analogies[0].boundary} (id ${analogies[0].observationId})`;
    if (used + head.length + first.length + 2 <= DEFAULT_CONTINUITY_CHAR_BUDGET) {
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
    const sepCost = lines.length > 0 ? 1 : 0;
    if (used + sepCost + head.length + first.length + 2 <= DEFAULT_CONTINUITY_CHAR_BUDGET) {
      if (lines.length > 0) {
        lines.push("");
        used += 1;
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

// The ids of the entries left in a snapshot. Read off the printed text rather
// than off the observations behind it: what the log claims is what printed, and
// the drop above happens on the text.
function snapshotIds(snapshot: string): string[] {
  const ids: string[] = [];
  for (const line of snapshot.split("\n")) {
    if (ENTRY_HEAD.test(line)) ids.push(...mentionedIds(line));
  }
  return ids;
}

// The head of one snapshot entry (memory/observations/files.ts). Matched rather
// than any line starting with "- " because a body carried under an entry is
// markdown and can hold a bullet list of its own.
const ENTRY_HEAD = /^- \[[a-z-]+\] /;

// Drop the entries a standing statement already rests on, bodies and all: what
// has been read is in the statement above, and carrying the evidence for it
// into every turn as well is what the two layers exist to stop (docs/48).
//
// Reachable all the same — observation_search and observation_read see the
// whole store, and the statement carries the ids.
export function dropCoveredObservations(
  snapshot: string,
  covered: ReadonlySet<string>,
): string {
  if (snapshot === "" || covered.size === 0) return snapshot;
  const kept: string[] = [];
  // Whether the entry currently being read was dropped; its body and the blank
  // line after it follow it out.
  let dropping = false;
  for (const line of snapshot.split("\n")) {
    if (ENTRY_HEAD.test(line)) {
      dropping = mentionedIds(line).some((id) => covered.has(id));
      if (dropping) continue;
    } else if (dropping) {
      continue;
    }
    kept.push(line);
  }
  return kept.join("\n").trim();
}
