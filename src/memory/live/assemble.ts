// The observation module's single assembly exit. Two narrow reads over what the
// system knows about the user:
//
//   assembleReaderSection()   — what is known about the reader, rendered for a
//                               prompt outside the reading conversation.
//   assembleReadingContext()  — a short plain-text signal of what the user has been
//                               reading and stuck on lately, distilled from the
//                               per-topic observation indexes, recent first.
//
// The reading-signal builder is pure (assembleReadingSignal, over given index
// entries) so it unit-tests without a filesystem; the async wrapper wires it to
// the live store and topic list. Nothing here changes the storage format.

import { listTopics } from "../../platform/app/topics";
import { readObservationIndex } from "./live";
import { listStatements } from "./statements";
import { localDate } from "../observations/files";
import type { ObservationIndexEntry, ObservationType } from "../observations/types";
import {
  readerStatementSection,
  type ReaderStatementSectionOptions,
} from "../statements/section";
import type { Statement } from "../statements/types";

// What is known about the reader, as a prompt block (statements/section.ts).
// Every scenario reads the one knowledge store: the reading turn renders it
// itself, through the memory paragraph, and everything else — the door, the day's
// call — comes through here
// (docs/48, docs/61). Empty string when nothing is known.
export async function assembleReaderSection(
  opts: ReaderStatementSectionOptions = {},
): Promise<string> {
  return readerStatementSection(await assembleStatements(), {
    asOfDay: localDate(Date.now()),
    ...opts,
  });
}

// Every statement there is, in file order. Never throws: a prompt is assembled
// with what could be read, and a store that will not open costs the memory
// paragraph rather than the turn.
export async function assembleStatements(): Promise<Statement[]> {
  try {
    return await listStatements();
  } catch (e) {
    console.warn("failed to read statements", e);
    return [];
  }
}

// Default character budget for the reading-episode signal. A hint, not a hard
// cut mid-line: whole lines are added until the next one would exceed it.
export const READING_SIGNAL_BUDGET = 500;

// The two observation types that make up the signal: where the reader is, and what
// they are stuck on / asking. Each maps to a labeled section in the output.
const SIGNAL_SECTIONS: { type: ObservationType; heading: string }[] = [
  { type: "reading-position", heading: "Reading recently" },
  { type: "stuck-point", heading: "Open questions and stuck points" },
];

export interface TopicObservationSignal {
  topicName: string;
  entries: ObservationIndexEntry[];
}

interface SignalLine {
  type: ObservationType;
  text: string;
  updated: string;
}

// Build the reading-episode signal from each topic's observation index. Pure: no I/O.
// Lines are picked newest-updated first across all topics until the budget would
// be exceeded, then rendered grouped under their section headings (each group
// keeps newest-first order). Returns "" when nothing qualifies.
export function assembleReadingSignal(
  topics: TopicObservationSignal[],
  opts: { budget?: number } = {},
): string {
  const budget = opts.budget ?? READING_SIGNAL_BUDGET;
  const headingFor = new Map(SIGNAL_SECTIONS.map((s) => [s.type, s.heading]));

  const candidates: SignalLine[] = [];
  for (const topic of topics) {
    const name = topic.topicName.trim() || "Untitled";
    for (const e of topic.entries) {
      if (!headingFor.has(e.type)) continue;
      const summary = e.summary.trim();
      if (!summary) continue;
      candidates.push({ type: e.type, text: `- ${name}: ${summary}`, updated: e.updated });
    }
  }
  // Newest first; ties broken by text so the order is deterministic.
  candidates.sort((a, b) => b.updated.localeCompare(a.updated) || a.text.localeCompare(b.text));

  const picked: SignalLine[] = [];
  let used = 0;
  for (const c of candidates) {
    const cost = c.text.length + 1; // + newline
    if (picked.length > 0 && used + cost > budget) break;
    picked.push(c);
    used += cost;
  }
  if (picked.length === 0) return "";

  const out: string[] = [];
  for (const section of SIGNAL_SECTIONS) {
    const lines = picked.filter((p) => p.type === section.type);
    if (lines.length === 0) continue;
    if (out.length > 0) out.push("");
    out.push(`${section.heading}:`);
    for (const l of lines) out.push(l.text);
  }
  return out.join("\n");
}

// Live assembly: gather every topic's observation index and distill the signal. Never
// throws — a failed topic read contributes nothing rather than blocking a caller
// (a briefing must not depend on this). Returns "" when there is no signal.
export async function assembleReadingContext(
  opts: { budget?: number } = {},
): Promise<string> {
  try {
    const topics = await listTopics();
    const signals: TopicObservationSignal[] = [];
    for (const t of topics) {
      const entries = await readObservationIndex(t.id).catch((): ObservationIndexEntry[] => []);
      if (entries.length) signals.push({ topicName: t.name, entries });
    }
    return assembleReadingSignal(signals, opts);
  } catch {
    return "";
  }
}
