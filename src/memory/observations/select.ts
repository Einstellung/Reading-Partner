// Opening snapshot (docs/02 part 2, read side): a short per-topic digest
// injected at conversation start — reading position, open stuck-points, recent
// understandings. A snapshot, not a dump: hard caps per type and overall.

import { serializeIndexLine } from "./files";
import type { ObservationIndexEntry, ObservationType } from "./types";

const PER_TYPE_CAP: Record<ObservationType, number> = {
  "reading-position": 2,
  "stuck-point": 4,
  "cannot-explain": 3,
  "can-explain": 2,
  "understood-concept": 3,
  belief: 3,
  correction: 2,
};
const TOTAL_CAP = 12;

// Order in which the sections matter to a fresh conversation.
const TYPE_ORDER: ObservationType[] = [
  "reading-position",
  "stuck-point",
  "cannot-explain",
  "understood-concept",
  "can-explain",
  "belief",
  "correction",
];

// Index entries -> snapshot lines. Entries within a type keep newest-updated
// first. Empty input yields "" (the caller then skips the whole section).
export function buildObservationSnapshot(entries: ObservationIndexEntry[]): string {
  const lines: string[] = [];
  for (const type of TYPE_ORDER) {
    const ofType = entries
      .filter((e) => e.type === type)
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .slice(0, PER_TYPE_CAP[type]);
    for (const e of ofType) {
      if (lines.length >= TOTAL_CAP) return lines.join("\n");
      lines.push(serializeIndexLine(e));
    }
  }
  return lines.join("\n");
}

// The few observations a shortened snapshot keeps (the budget ladder's
// observation-trim rung). Newest-updated first inside a type, but the types are
// walked in the caller's order, so a caller that leads with the type its prompt
// leans on keeps those lines when the window forces the rest out. Types the
// caller does not name follow in the default order rather than being dropped.
export function trimObservations<T extends ObservationIndexEntry>(
  entries: readonly T[],
  limit: number,
  order: readonly ObservationType[] = TYPE_ORDER,
): T[] {
  const walk = [...order, ...TYPE_ORDER.filter((t) => !order.includes(t))];
  const out: T[] = [];
  for (const type of walk) {
    if (out.length >= limit) break;
    const ofType = entries
      .filter((e) => e.type === type)
      .sort((a, b) => b.updated.localeCompare(a.updated));
    out.push(...ofType.slice(0, limit - out.length));
  }
  return out;
}

export interface ObservationPromptSectionOptions {
  /** Compact rendering for non-reading / door turns so tool guidance stays
   *  minimal under the tight 300-token non-reading memory budget. */
  compact?: boolean;
}

// The observations paragraph appended to the conversation system prompt: the
// snapshot plus the tool guidance (active recall discipline, correction
// ownership).
export function observationPromptSection(
  snapshot: string,
  hasTools: boolean,
  opts: ObservationPromptSectionOptions = {},
): string {
  const lines: string[] = [];
  if (snapshot) {
    lines.push(
      "Your observations of this reader in this topic (gathered in earlier",
      "sessions; dates are absolute):",
      snapshot,
    );
  }
  if (opts.compact) {
    if (hasTools) {
      if (lines.length > 0) lines.push("");
      lines.push(
        "Observation tools: observation_search(query), observation_read(id), observation_update(action, ...).",
        "Search before answering about the reader's history; update right away if they correct an observation.",
      );
    }
    return lines.join("\n");
  }
  // What to do with them. Not gated on the snapshot carrying anything: this
  // paragraph was written for the classroom prompt and fired only when the
  // opening snapshot was non-empty, which is the turn where it matters least —
  // an observation the model finds with observation_search mid-turn needs the
  // same handling as one it was handed. It still needs one of the two to be
  // there, since with no observations and no way to find any it is advice about
  // nothing.
  if (snapshot || hasTools) {
    if (lines.length > 0) lines.push("");
    lines.push(
      "On a recorded stuck point, match your move to the gap instead of rewording:",
      "keep the same example if arithmetic/steps broke; lower the dimensionality or",
      "switch analogy if the representation itself is opaque; test their hypothesis",
      "directly if they propose a wrong rule; when stuck again, name the hidden",
      "premise first. Reuse any working analogy within its stated validity boundary.",
    );
  }
  if (hasTools) {
    if (lines.length > 0) lines.push("");
    lines.push(
      "Observation tools:",
      "observation_search(query) keyword-searches your observations of this reader;",
      "observation_read(id) reads one observation in full (with its evidence anchors);",
      "observation_update(action, ...) creates, updates, or deletes an observation.",
      "",
      "Before answering a question about the reader's own history (what they read,",
      "asked, believed, or struggled with), first think about what to look for —",
      "which book, which concept, roughly when — then search your observations.",
      "Check whether what came back actually answers the question; if it doesn't,",
      "re-search with different terms before concluding you don't know.",
      "",
      "These observations are yours to maintain; the user never edits them directly.",
      "They are what you noticed, so the reader can disagree with one: if they say",
      "an observation is off, fix it with observation_update right away and",
      "acknowledge briefly.",
    );
  }
  return lines.join("\n");
}
