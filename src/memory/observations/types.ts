// AI observations (docs/02 part 2, M8; docs/48): one observation per markdown
// file with a small frontmatter, plus an index file (one line per observation)
// that is what gets loaded into context. Dates are absolute ("YYYY-MM-DD") at
// write time. One flat store for the whole library — `topic` is a field on the
// record, not a directory the record lives in.

// can-explain / cannot-explain come out of a retell (docs/31): the reader has
// finished the book and is being asked to give it back out loud. They are not
// stuck-point in a milder form — stuck-point is not having understood it while
// reading, these two are having understood it and not being able to say it. Nor
// are they one neutral type with a verdict inside, because what the next
// retell keeps when the window is tight is decided by type order
// (reading/retell/turn.ts), and "cannot say this chapter" has to sort near the top.
export const OBSERVATION_TYPES = [
  "reading-position",
  "stuck-point",
  "cannot-explain",
  "can-explain",
  "understood-concept",
  "belief",
  "correction",
] as const;

export type ObservationType = (typeof OBSERVATION_TYPES)[number];

export function isObservationType(v: string): v is ObservationType {
  return (OBSERVATION_TYPES as readonly string[]).includes(v);
}

// How strong the evidence of understanding actually is (backported from retell
// examiner rigor into ordinary reading memory):
// - explained-to-reader: the AI explained it; never mastery evidence.
// - reader-said-understood: the reader said "懂了" / "got it" or parroted a
//   formula form; never sufficient to close a stuck point as mastered.
// - reader-recalled-one-relation: the reader explained one relation in their
//   own words — provisional/partial progress; keep unverified gaps recorded.
// - verified-transfer: the reader applied the idea accurately on a new example
//   or case — sufficient to close a stuck point.
export const MASTERY_EVIDENCE_LEVELS = [
  "explained-to-reader",
  "reader-said-understood",
  "reader-recalled-one-relation",
  "verified-transfer",
] as const;

export type MasteryEvidenceLevel = (typeof MASTERY_EVIDENCE_LEVELS)[number];

export function isMasteryEvidenceLevel(v: string): v is MasteryEvidenceLevel {
  return (MASTERY_EVIDENCE_LEVELS as readonly string[]).includes(v);
}

// Whether an understood-concept observation carries strong enough mastery
// evidence to close a stuck point.
// - Explicit `verified-transfer` closes.
// - Explicit weaker/partial levels (`explained-to-reader`,
//   `reader-said-understood`, `reader-recalled-one-relation`) NEVER close.
// - Unrecognized `mastery:` frontmatter values (`masteryUnknown`) NEVER close.
// - Absent `mastery` (no `mastery:` key at all) is accepted ONLY as historical
//   read-compat for legacy files written before mastery grading existed; new
//   writes through observation_update must specify `mastery` explicitly.
export function closesStuckPoint(
  input?: MasteryEvidenceLevel | Pick<Observation, "mastery" | "masteryUnknown">,
): boolean {
  if (typeof input === "string") return input === "verified-transfer";
  if (input === undefined) return true;
  if (input.mastery !== undefined) return input.mastery === "verified-transfer";
  if (input.masteryUnknown !== undefined) return false;
  return true;
}

// Book-scoped structured concept/symbol/paper role anchors so adjacent pages
// and threads keep a consistent mental map of who does what.
export const PAPER_ANCHOR_FIELDS = [
  "problem",
  "assumption",
  "method",
  "evidence",
  "limitation",
] as const;

export type PaperAnchorField = (typeof PAPER_ANCHOR_FIELDS)[number];

export function isPaperAnchorField(v: string): v is PaperAnchorField {
  return (PAPER_ANCHOR_FIELDS as readonly string[]).includes(v);
}

export interface MathSymbolAnchor {
  kind: "math";
  symbol: string;
  object: string;
  role: string;
  source?: string;
}

export interface PaperElementAnchor {
  kind: "paper";
  aspect: PaperAnchorField;
  label: string;
  detail: string;
  source?: string;
}

export type ConceptAnchor = MathSymbolAnchor | PaperElementAnchor;

// Evidence anchors: an observation points back to its sources — annotation ids
// and/or message anchors — so it can be traced to the original marks and
// conversation turns. A message anchor is "<messageId>@<threadId>:<ts>", or
// either half alone — the pair is what everything stored before message ids
// carries. All three forms are resolved by anchors.ts.
export interface EvidenceAnchors {
  annotationIds: string[];
  messageIds: string[];
}

// The days an observation's evidence actually covers, on the reader's own
// clock. This is what dates an observation, in place of the machine clock the
// pass happens to run on: the arrears sweep comes back to a thread every half
// hour for as long as it is owed, so a conversation is read days after it
// happened. Measured on one real store: 38 of 110 placeable observations carry
// a date their own evidence does not support, the worst off by 17 days.
export interface EvidenceDates {
  first: string; // YYYY-MM-DD
  last: string;
}

export interface Observation {
  id: string;
  type: ObservationType;
  // One line, shown in the index and the opening snapshot.
  summary: string;
  // Full markdown body; evolutions ("was stuck on X, resolved on <date>") live here.
  body: string;
  created: string; // YYYY-MM-DD
  updated: string; // YYYY-MM-DD
  anchors: EvidenceAnchors;
  // The book this was observed on (library.ts content hash). Absent on every
  // observation written before it existed, and on anything not about one book.
  //
  // Observations are stored per topic and a topic is several books, so "which
  // book is this about" had only one answer: reverse-lookup the annotation ids
  // in anchors against that book's annotations file. That still works and is
  // still the fallback; this field is the same answer without the lookup, and
  // the only answer for an observation whose evidence is messages rather than
  // marks. Page numbers in the body are not an answer at all — two of the books
  // measured have the same page range about different subjects (docs/09).
  bookId?: string;
  // The topic the session that wrote this was in (platform/app/topics.ts). An
  // archival label, never a retrieval key (docs/48): a topic gets renamed, split
  // and merged, and one book sits in several at once. What reads it is the
  // addressing — which observations a prompt for this topic loads, which bucket
  // a cross-topic search labels a hit with — and nothing scores on it.
  //
  // Optional because the field is younger than the files. Everything written
  // through the adapter carries it; entries older than the field have none.
  topic?: string;
  // Mastery evidence level for understanding / progress observations. Absent on
  // older files and on observations where mastery grading does not apply.
  mastery?: MasteryEvidenceLevel;
  // Raw unrecognized `mastery:` value from a file written by a newer/corrupted
  // build. Preserved on rewrite and never treated as legacy closing-eligible.
  masteryUnknown?: string;
  // What remains unverified when progress is partial or provisional.
  unverified?: string;
  // An analogy or intuition that clicked for this reader (e.g. 1D dual-ruler),
  // always paired with `analogyBoundary` so later turns do not over-generalize.
  analogy?: string;
  // Explicit validity boundary of `analogy` (where the intuition stops applying).
  analogyBoundary?: string;
  // Book-scoped key symbol/object/paper role anchors recorded during reading so
  // adjacent pages and threads reconnect seamlessly.
  conceptAnchors?: ConceptAnchor[];
  // The stuck points (observation ids) this one records the reader getting
  // past. Set only when it is created, on an understood-concept or can-explain
  // backed by a line the reader said (tools.ts), and never edited: a stuck point
  // is closed by a later observation pointing back at it, not by rewriting it,
  // so closing one adds a file and changes none (open-stuck.ts). Absent on
  // everything else.
  resolves?: string[];
  // Frontmatter pairs this build has no field for, kept so it can write them
  // back out (files.ts). Opaque above the file format: nothing reads a value
  // here, and the store carries it through an update only because it spreads
  // the entry it read. Absent when the file had none.
  //
  // It is here so a device running an older build is not the thing that deletes
  // a field a newer one added. Sync cannot catch that deletion — it is an
  // ordinary line-level edit to a merge that reads these files as prose — so
  // both devices converge on the loss with nothing written down.
  extra?: [string, string][];
}

// The per-line view of the index file — everything the snapshot needs without
// reading the observation bodies.
export interface ObservationIndexEntry {
  id: string;
  type: ObservationType;
  summary: string;
  updated: string; // YYYY-MM-DD
  // The topic the entry is filed under, so one topic's prompt can be built from
  // the index alone rather than by opening every entry file. Dropped from the
  // projection handed to a model, which is already one topic's worth.
  topic?: string;
}

export interface RetainInput {
  type: ObservationType;
  summary: string;
  body: string;
  anchors?: Partial<EvidenceAnchors>;
  // Stamped by the caller that mounted the tools, never asked of the model: the
  // book being read is a fact about the session, and a model asked for it fills
  // it in wrong.
  bookId?: string;
  // The days the evidence above covers, computed by the caller from the lines
  // and marks the model cited (tools.ts). Stamped the same way and for the same
  // reason as bookId: which day a message was sent is a fact the program holds.
  // Absent only where nothing dates the evidence — a live conversation, which
  // is happening now, so there the clock is the right answer.
  observed?: EvidenceDates;
  // Stamped by the adapter from the topic it is mounted on, never asked of the
  // model. Same rule as bookId above.
  topic?: string;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  analogy?: string;
  analogyBoundary?: string;
  conceptAnchors?: ConceptAnchor[];
  resolves?: string[];
}

// A correction patch; every field optional, anchors replace when given.
export interface ObservationPatch {
  type?: ObservationType;
  summary?: string;
  body?: string;
  anchors?: Partial<EvidenceAnchors>;
  bookId?: string;
  // The days this correction's evidence covers. `updated` moves to its last day
  // rather than to today; see ObservationFileStore.update.
  observed?: EvidenceDates;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  analogy?: string;
  analogyBoundary?: string;
  conceptAnchors?: ConceptAnchor[];
}

export interface ObservationHit {
  entry: Observation;
  score: number;
  snippet: string;
}
