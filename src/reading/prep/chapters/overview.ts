// The second pass (docs/09): the chapter graph. Every chapter's spine is written
// first, in parallel, and each one can say what it builds on — the chapter's own
// back-references are in its pages. What no chapter can say is what comes to
// depend on it, so one call reads all the spines at once, connects them, and
// writes the edges the other way round.
//
// It never touches the book: the spines are the input, which is what makes this
// one call instead of one per chapter.
//
// It lands in the same file the whole-book framework used to (overview.md), and
// the state keeps the name overviewStatus. Pure prompt parts; the AI call is
// wired in live.ts.

import { aiLanguageName, type AiLanguage } from "../../../platform/app/settings";

// The graph prompt for a given output language. The output language is templated
// into the "Write in ___" line rather than pinned by an appended instruction, so
// the prompt carries exactly one language directive: "auto" keeps the English
// default, a set language replaces it.
export function overviewSystemPrompt(aiLanguage: AiLanguage = "auto"): string {
  const lang = aiLanguageName(aiLanguage) ?? "English";
  return [
    "You are preparing a book for a reading companion that supports both",
    "chapter-by-chapter teaching and a cross-chapter deep spoken lecture. Every",
    "chapter's dossier is below; each captures its coverage, dependencies,",
    "mechanisms, counter-intuitions, cases, data, and limits.",
    "",
    "Write the whole-book synthesis and chapter graph. You are reading the",
    "dossiers only — the book is not in front of you. Do not add anything that",
    "is not in them, and keep every `ch.N` and `[p.N]` anchor you carry over.",
    "",
    `Write in ${lang} as markdown, in exactly these five sections:`,
    "",
    "## Through-line",
    "Three to five lines: what the book is building, chapter block by chapter",
    "block. Not a summary of each chapter — the dossiers already hold those.",
    "",
    "## Chapters",
    "One block per chapter, in order, exactly:",
    "`ch.N <title>`",
    "`  needs: ch.A, ch.B — what it takes from them` (or `needs: nothing`)",
    "`  feeds: ch.C, ch.D — what they take from it` (or `feeds: nothing later`)",
    "A `feeds` edge must be the mirror of a `needs` line in that later chapter's",
    "dossier, or something that dossier plainly relies on. Do not invent an edge to",
    "make a chapter look connected; `feeds: nothing later` is a real answer and is",
    "the useful one for an appendix, an acknowledgements section or a coda.",
    "",
    "## Entry points",
    "Which chapters a reader can start at with nothing before them, and for each of",
    "the rest the shortest chain that has to come first. One line each.",
    "",
    "## Core Tension & Master Model",
    "Break free from the physical table of contents: state the central real-world",
    "paradox or counter-intuitive thesis of the whole book (2-3 sentences), the",
    "unifying master model or contrast axis that ties everything together, and",
    "the strongest bottom-line reveal backed by specific `[p.N]` anchors.",
    "",
    "## Cross-Chapter Themes",
    "Reorganize the substantive chapters into 4 to 6 thematic pillars (skipping",
    "pure back matter like notes/references/index). For each pillar give a clear",
    "title, which chapters belong (`ch.A, ch.B, ...`), what listener objection or",
    "question it answers, the causal mechanisms, key concrete data/cases `[p.N]`,",
    "and any actionable tactic pulled forward from later chapters.",
    "",
    "Output only those five sections.",
  ].join("\n");
}

// The chapter spines, section by section, as the model's input.
export function overviewUserMessage(chapters: { index: number; title: string; body: string }[]): string {
  const parts: string[] = ["Here are the chapter spines:"];
  for (const c of chapters) {
    parts.push(`=== ch.${c.index} ${c.title} ===\n${c.body.trim()}`);
  }
  parts.push("Write the chapter graph now.");
  return parts.join("\n\n");
}
