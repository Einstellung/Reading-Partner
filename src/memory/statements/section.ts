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

import type { Statement } from "./types";

// Live statements of one kind — not superseded, and for a concern not lapsed
// (docs/info/88: a concern the reader stopped following is not read) — the
// reader's own words before what a pass concluded — they are not equally revisable, and the model acts on the first
// thing it reads (live/memory-section.ts says the same of the reading turn).
export function standingStatements(statements: readonly Statement[], kind: Statement["kind"]): Statement[] {
  const live = statements.filter(
    (s) => s.kind === kind && !s.supersededBy && s.lapsed !== true && s.text.trim() !== "",
  );
  return [...live.filter((s) => s.author === "reader"), ...live.filter((s) => s.author !== "reader")];
}

export function formatStatementLine(s: Statement): string {
  const tags: string[] = [];
  if (s.mastery) tags.push(`mastery: ${s.mastery}`);
  if (s.unverified?.trim()) tags.push(`unverified: ${s.unverified.trim()}`);
  if (s.boundary?.trim()) tags.push(`boundary: ${s.boundary.trim()}`);
  const meta = tags.length > 0 ? ` [${tags.join("; ")}]` : "";
  return `- ${s.text.trim()}${meta} (id ${s.id})`;
}

function block(heading: readonly string[], statements: readonly Statement[]): string[] {
  if (statements.length === 0) return [];
  // Every line carries its id so the model can name one when it acts on it, and
  // so the reader can be told which line to argue with.
  return [...heading, ...statements.map(formatStatementLine)];
}

/**
 * What is known about the reader, rendered for a prompt. Empty string when
 * nothing is known — a heading over nothing reads as a reader with nothing to
 * them, and the caller prints its own placeholder instead.
 */
export function readerStatementSection(statements: readonly Statement[]): string {
  const profile = standingStatements(statements, "profile");
  const known = standingStatements(statements, "known");
  const concerns = standingStatements(statements, "concern");
  const out: string[] = [];
  out.push(
    ...block(
      [
        "What this reader has said about themselves, and what has been concluded from",
        "how they read (their own words first):",
      ],
      profile,
    ),
  );
  for (const next of [
    block(["What they already understand, and what they do not (their own words first):"], known),
    block(["What they are keeping an eye on at the moment:"], concerns),
  ]) {
    if (next.length === 0) continue;
    if (out.length > 0) out.push("");
    out.push(...next);
  }
  return out.join("\n");
}
