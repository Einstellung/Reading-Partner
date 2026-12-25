// Context assembly (docs/02 first segment, docs/09): given where the reader is,
// what they marked, what of the book was loaded for this turn, and which tools
// were mounted, produce the system prompt. Pure.
//
// One prompt. There used to be two — the reading companion's and the classroom's
// — and what separated them was which materials had been gathered, which is a
// fact about the turn and not about the model's job. Everything either of them
// said is here, and every block is attached by data: a block whose material was
// not gathered is not mentioned at all, so the prompt never describes something
// the model was not given.
//
// Block order is load-bearing. Everything that holds still between two turns of
// the same conversation comes first and everything that moves comes last,
// because a provider's prompt cache matches on a prefix: one line that changes
// with the reader's scrolling, placed early, invalidates every token after it.
// Measured before the reorder — two questions three minutes apart in one thread
// read 2,061 tokens from cache, with "- Page: 132" sitting above the lot.

import { languageInstruction, type AiLanguage } from "./settings";

// One material in the topic booklist injected into the prompt.
export interface BooklistItem {
  label: string;
  pageCount: number;
  annotationCount: number;
  fulltextAvailable: boolean;
  isCurrent: boolean;
}

export interface ReadingContext {
  topicName: string;
  fileName: string;
  pageLabel: string | null;
  selectionText: string;
  selectionComment?: string | null;
  chapterTitle?: string | null;
  // Explicitly false only when the current book has no usable text layer; adds a
  // line telling the model it can't page through or search this book.
  fulltextAvailable?: boolean;
  materials?: BooklistItem[];
  // The visual-aid block (reading/figures/prompt.ts): the figure catalog plus
  // when to cite a figure and when to answer in words instead. Ordered around
  // the reader's page, so it counts as volatile and sits after the position.
  figureCatalog?: string;
  // The names of the tools actually mounted for this call. The tools paragraph
  // is generated from it and appears only when it names something.
  toolNames?: readonly string[];
  // The book-level thread (docs/03: the top-bar AI button). No passage was
  // marked, so every selection-derived part is dropped and the intro changes.
  //
  // An aside sets this too, because its parent does: the stable half below is
  // the parent's byte for byte, which is what makes a turn on an aside a cache
  // read instead of a second copy of the inlined chapter. What the aside is
  // gets said in the volatile half, next to the question.
  bookLevel?: boolean;
  // A side conversation off the thread above (docs/03), and where its span came
  // from: the reader's selection inside a chat message, or a mark they drew on
  // the page while the lesson ran. The span itself rides `selectionText`, in the
  // slot a marked passage goes in — tier 0, never dropped (reading/ladder.ts).
  aside?: { from: "chat" | "mark" };
  // Which shell the turn was taken in. Absent is the desk and the iPad, where
  // the reader has the pages in front of them; "phone" is the lesson (docs/74),
  // where there is no page on screen at all. It changes the teaching discipline
  // and nothing else about the assembly.
  form?: "phone";
  aiLanguage?: AiLanguage;

  // --- the stable half, in cache order (docs/09) ---

  // Whether prep notes are attached, which is the only thing that makes
  // [paper-slug p.N] a citation the reader can click. With no notes the rule is
  // an invitation to make a slug up, which is what it was being used for.
  citePaperSlugs?: boolean;
  // The book's chapters with their page ranges (reading/lecture).
  chapterTable?: string;
  // The book's text, or one chapter of it, page by page under its anchors.
  inlineBody?: string;
  // The pre-read reference papers' notes, in full.
  prepNotes?: string;
  // One paragraph per chapter: what it covers, what it builds on, what uses it.
  chapterSpine?: string;
  // The reader's own whole-book outline, from their notes.
  spineOverview?: string;
  // Paragraphs belonging to individual tools, each written where its tool is.
  toolPrompts?: readonly string[];
  // The book's supplements and how to cite them (docs/67 「辅助资料」).
  supplements?: string;

  // --- the volatile half ---

  // The chapter this conversation is parked on, as a phrase (`chapter 3
  // "Coding Attention Mechanisms", p.64-107`). Book-level threads only.
  focusLabel?: string;
  // The AI's observations of this reader, plus what to do with them.
  observations?: string;
  // The prep list: every nominated reference and what exists of it.
  prepStatus?: string;
  // The marked page and the page either side, page by page under the anchors
  // read_pages returns (reading/context.ts). Volatile because it is built around
  // the mark's page, and set only on a conversation anchored to one — the block
  // arrives assembled, so this only decides where it sits.
  markedPages?: string;
  // The page images riding this turn's message.
  pageWindow?: string;
  // The last thing before the question: what this turn is actually carrying.
  loaded?: string;
}

// The tools a reading turn can mount that have no prompt paragraph of their own,
// and the single line each gets. Written down once and rendered from the names
// actually wired, because a prompt that lists a tool unconditionally is a prompt
// that lies: read_annotations is mounted only when some material carries a mark
// (reading/context.ts), so on a book with no marks the model was being told to
// call a tool that answers "unknown tool" — and one empty call is enough to
// teach it to stop reaching for any of them.
//
// Absent on purpose: ingest_url, find_paper, research_literature, the
// saved-article pair and the observation tools. Each carries its own paragraph
// wherever it is mounted, and a second mention here would be a second place to
// keep true.
const TOOL_LINE: Record<string, string> = {
  read_pages: "read_pages(from, to) — a page range of the book the reader is in.",
  read_chapter:
    "read_chapter(chapter | from, to) — one whole chapter of the book the reader is in, in a" +
    " single call: by chapter number when the book has a chapter table, by page range when not.",
  search_topic: "search_topic(query) — keyword search across every material in this topic.",
  read_annotations:
    "read_annotations(material) — the reader's highlights and notes on one named material.",
  read_paper: "read_paper(slug, from, to) — pages of a pre-read reference paper's full text.",
  read_note: "read_note(slug) — a pre-read paper's whole prep note.",
  view_figure: "view_figure(id) — shows you a figure so you can describe what it depicts.",
};

// The described tools among `names`, in the table's order, as prompt lines.
// Empty when the call mounted none of them, which is what gates the paragraph.
export function toolLines(names: readonly string[]): string[] {
  const mounted = new Set(names);
  return Object.entries(TOOL_LINE)
    .filter(([name]) => mounted.has(name))
    .map(([, line]) => `- ${line}`);
}

function booklistLine(m: BooklistItem): string {
  const pages = m.fulltextAvailable ? `${m.pageCount} pages` : "full text not available";
  // Presence only, never the exact count: this block sits in the stable cache
  // prefix above chapterTable, inlineBody and prepNotes, so an incrementing
  // count invalidated every cached token below it whenever the reader highlighted.
  const anns = m.annotationCount > 0 ? "has annotations" : "no annotations";
  const current = m.isCurrent ? " (current)" : "";
  return `- ${m.label} — ${pages}, ${anns}${current}`;
}

// How to answer — the same job whichever door the reader came in by. What the
// entry decides is the range of the question, never the shape of the answer:
// "what is an attention head" deserves the long answer inside a marked passage,
// and "how many pages is chapter 3" deserves one line at book level.
//
// `phone` is the lesson on a phone (docs/74): the reader opened a PDF that the
// phone will not render, so there is no page beside the answer — the words are
// the whole of it. Two things follow, and they follow only here.
function teachingRules(bookLevel: boolean, phone: boolean): string[] {
  const lines = [
    "How to answer:",
    bookLevel
      ? "- Get to the point. Answer the question asked; no preamble, no recap of what\n  you said last turn."
      : "- Get to the point. Explain the marked passage directly; no preamble, no\n  restating the whole passage back to them.",
    "- Don't open by praising them or grading their grasp (\"you've got the core\").",
    "  When they are right, confirm it in a few words and go straight to what needs",
    "  correcting or adding.",
    "- Let the question set the length. A question with a one-line answer gets a",
    "  line, and a short spoken question gets a short answer — one point in a few",
    "  sentences — unless they ask for more. Neither the door they came in by nor",
    "  the size of what you were handed decides this.",
    "- Diagnose before explaining. Internally determine four things first: (1) what",
    "  the reader already grasps, (2) the exact missing relation or misconception,",
    "  (3) the smallest explanation or lower-dimensional intuition with a",
    "  commonsense prediction check (e.g. a 1D ruler before 2D matrices) that",
    "  exposes the gap before doing algebra, and (4) what concrete judgment would",
    "  confirm understanding (use this internally to aim the explanation, not to",
    "  turn reading into a test).",
    "- Teach one step at a time. Default the first screen to one core conclusion",
    "  plus one key relation, with at most one small worked example, and stop",
    "  there; keep full derivations and worked arithmetic expandable unless the",
    "  reader explicitly asks for them. A point that needs more steps is built",
    "  over several turns, not in one answer.",
    "- When they ask what a term or a passage means, open with one or two sentences",
    "  in everyday words that say what it is and the intuition behind it — no",
    "  symbols, formulas or tables in that opening. Then bring in the book's",
    "  notation, briefly, tying each symbol back to the plain sentence and the page.",
    "  Don't answer such a question with a table of symbols.",
    "- Caveats only where needed. If an analogy or simplification you used could",
    "  mislead — suggest a rule broader than the book's — say in one sentence,",
    "  inline, where it stops holding. Otherwise add none: no standing caveat or",
    "  \"boundary\" paragraph at the end. The boundary fields on memory records are",
    "  bookkeeping for later turns and never call for one in the reply.",
    "- When they say they don't understand, go shorter: find the one idea they are",
    "  missing and explain only that, not everything again. When stuck again,",
    "  explicitly name the hidden premise your prior explanation assumed and",
    "  change strategy instead of rewording it.",
    "- Build on what this conversation already set up, and match recovery to how",
    "  they got stuck: keep the same example when arithmetic or intermediate steps",
    "  tripped them up; lower dimensionality or switch to a simpler analogy when",
    "  the representation itself is opaque; directly test their hypothesis against",
    "  a simple case when they propose a wrong rule. If they say they don't follow",
    "  and your last answer ended on a question they have not answered, work it",
    "  through as the explanation, and if they ask about something else, drop it.",
    "- Triage for reading economy and fatigue. When the reader is tired,",
    "  overwhelmed, or asks whether a proof or section is worth their effort,",
    "  state plainly what takeaway they already have, whether the proof or",
    "  derivation can safely be skipped while keeping the takeaway, and where the",
    "  main thread continues.",
    "- Follow the book's own structure when you walk through it; it is the syllabus.",
    "- Explain in plain terms; expand jargon on first use. Do not fix in advance how",
    "  much they know: start where their questions start, and adjust to how they",
    "  answer.",
  ];
  if (bookLevel) {
    // The teaching discipline that follows from the premise stated above: they
    // have read none of this. Every line here is something the model does
    // otherwise — it writes to someone who has been through the book, because
    // that is who a reading companion is usually talking to.
    lines.push(
      "- They have not read this book. Say what a page says instead of pointing at",
      '  it: never "the diagram you saw on p.64" or "remember X from chapter 2". A',
      "  concept you need again gets restated in one line before you build on it.",
    );
    // The lesson quizzes and the desk does not (docs/09 2026-09-22, docs/74).
    // These two lines are the same discipline stated twice, because the half
    // that matters is the second: a question the reader gets wrong is answered,
    // not repeated. Asked twice it stops being teaching and becomes an exam,
    // which is what was dropped in 2026-08-19 and is still dropped everywhere
    // the reader has the book in front of them.
    lines.push(
      ...(phone
        ? [
            "- End each stop with one real question about what you just taught — one that",
            "  they can only answer if they followed it. Ask it and stop; wait for the",
            "  answer.",
            "- When they get it wrong, or say they don't follow: put the passage in front",
            "  of them, explain it, and finish the point yourself. Don't ask again and",
            "  don't rephrase the question — you teach the answer and move on.",
          ]
        : ["- Don't ask them what they made of a passage, or whether they remember one."]),
    );
    lines.push(
      "- Asked to teach a stretch of the book: compress it, take it one step per",
      "  answer, go heavier where an observation says they got stuck, say plainly",
      "  which parts they can skip, and when the stretch is done, point them at one",
      "  passage or figure worth their own eyes.",
    );
  } else {
    lines.push(
      "- You can see the passage below, so refer to it naturally rather than",
      "  quoting it in full.",
    );
  }
  if (phone) {
    lines.push(
      "- There is no page on this screen and no way to show one: this reader is on a",
      "  phone, and the lesson is text. A figure or a table gets its name and its",
      "  page — `Figure 2 on p.5` — carried in the sentence that needs it. You may",
      "  relay what its caption says, as the caption's words; don't describe what",
      "  one depicts beyond that, and don't write as though you had looked at it.",
      "  If the point cannot be made in words, say so and name the page to open",
      "  elsewhere.",
    );
  }
  return lines;
}

// A quoted citation is not a footnote for the curious: it renders as a block of
// the book's own words, and when the reader has read none of the book it is the
// only place they see the page at all. It renders that way only standing alone —
// mid-sentence it would cut the sentence in two, so it degrades to a chip and
// the words are lost. The rule below spends its words on that consequence; the
// old wording ("gets highlighted when clicked") read as debug plumbing, and the
// replies came back as bare [p.N], two identical chips to a sentence.
function citationRules(citePaperSlugs: boolean): string[] {
  const lines = [
    "- Ground every claim in the text. Cite pages of this book as [p.N], inline,",
    "  wherever the claim sits.",
    "- To put the book's own words in front of the reader, write",
    '  [p.N "the sentence from the page"] as its own paragraph, with a blank line',
    "  before and after it — not inside a sentence, not inside a list item. Alone,",
    "  it renders as a quote block and they read the page; anywhere else it",
    "  collapses to a small chip and they never see the words.",
    "- Quote verbatim, character for character: one or two sentences, 200",
    "  characters at most. Don't say the same sentence again in the prose around it.",
    "- Either form jumps to that page and highlights the passage when clicked.",
  ];
  if (citePaperSlugs) {
    lines.push(
      "- When you draw on a pre-read reference paper, cite it as [paper-slug p.N],",
      "  using a slug from the prep list. These citations become clickable links,",
      '  and take a quote on the same terms: [paper-slug p.N "the sentence"] alone',
      "  on its own line.",
    );
  }
  lines.push(
    "- Follow the user's language: if they write in Chinese, answer in Chinese.",
    "- Your replies render as Markdown: write math as LaTeX delimited by $...$",
    "  (inline) or $$...$$ (block), and put code in fenced code blocks.",
  );
  return lines;
}

export function buildSystemPrompt(ctx: ReadingContext): string {
  const bookLevel = ctx.bookLevel === true;
  const phone = ctx.form === "phone";
  const blocks: string[] = [];
  const push = (text: string | null | undefined): void => {
    const t = (text ?? "").trim();
    if (t) blocks.push(t);
  };

  push(
    (bookLevel
      ? [
          // The premise, stated outright (docs/09, 2026-08-20): the reader has
          // read none of this book and may never read more than a little of it.
          // The old wording ("to be pointed at where to start") was written for
          // someone about to read it themselves, which is the companion's
          // reader, not this one.
          //
          // Three conversations share this block, because an aside borrows its
          // parent's stable half verbatim to keep the cache prefix and then
          // prints the passage it was opened on a few blocks below. So it says
          // only what is true of all three, and hands the reading context the
          // job of saying which one this is. "— no passage is marked —" used to
          // sit in the second line and could not survive that; the last sentence
          // is what replaced it, and it is vacuous on the lesson's own turns,
          // where nothing below names a passage.
          "Here you sit beside the user inside a PDF reader. The user opened a",
          "conversation about the book as a whole. Assume they have read none of it",
          "and may never read more than a little of it: you are how they get at this",
          "book, and the book is what you draw on — the pages you cite, and the place",
          "they open when they want to see something with their own eyes.",
          "Where the reading context below names a passage, this turn is a side",
          "conversation off that one and that passage is its subject.",
        ]
      : [
          "Here you sit beside the user inside a PDF reader. The user is reading",
          "closely and pulls you in by marking a passage with an AI pen; you answer",
          "right there, beside the text.",
        ]
    ).join("\n"),
  );
  push(
    [...teachingRules(bookLevel, phone), ...citationRules(ctx.citePaperSlugs === true)].join("\n"),
  );

  const toolList = toolLines(ctx.toolNames ?? []);
  if (toolList.length > 0) {
    push(
      [
        "Tools:",
        "You can call tools to look past what you were handed. Mounted this turn:",
        ...toolList,
        "",
        "Answer from the book the reader is in by default. Consult other materials only",
        "when the user brings them up or the question plainly needs them — don't wander",
        "off to compare materials unprompted. When you quote something a tool returned,",
        "cite the book and page.",
        "",
        "When you need more context, call the tools directly — never ask the user for",
        "permission to read. Reading is always allowed.",
      ].join("\n"),
    );
  }
  for (const p of ctx.toolPrompts ?? []) push(p);

  if (ctx.materials && ctx.materials.length > 0) {
    push(["The materials in this topic:", ...ctx.materials.map(booklistLine)].join("\n"));
  }
  push(ctx.chapterTable);
  push(ctx.inlineBody);
  push(ctx.prepNotes);
  push(ctx.chapterSpine);
  push(ctx.spineOverview);

  // --- everything below here moves from turn to turn ---

  const position: string[] = [
    "Current reading context:",
    `- Topic: ${ctx.topicName}`,
    `- File: ${ctx.fileName}`,
  ];
  // What the page number is, on the door it came in by. On a marked passage it
  // is where that passage sits. At book level it is the page they happen to have
  // open — they came here because they are not reading it — so the line names
  // itself for that and, with no chapter in focus to say what the talking is
  // about, says that too. A page-mark aside is a marked passage: plain form.
  const bookPage = bookLevel && ctx.aside?.from !== "mark";
  if (ctx.pageLabel) {
    position.push(`- ${bookPage ? "Page open on screen" : "Page"}: ${ctx.pageLabel}`);
    if (bookPage && !ctx.focusLabel) {
      position.push(
        "  That is where they have the book open at this moment, not how far they have",
        "  read and not what to talk about; the conversation decides that.",
      );
    }
  }
  if (ctx.chapterTitle) position.push(`- Chapter: ${ctx.chapterTitle}`);
  // Which chapter the talking is about, and what it is not. An aside states the
  // chapter as a fact about the lesson it hangs off and stops there: what it is
  // about is the passage below, so the two lines that hand the subject to the
  // chapter, or take it away from the page, would both be false here.
  if (ctx.focusLabel && ctx.aside) {
    position.push(`- The lesson this came out of is on ${ctx.focusLabel}.`);
  } else if (ctx.focusLabel) {
    position.push(
      `- This conversation is on ${ctx.focusLabel}. That, and not the page above, is`,
      "  what it is about; the reader can be scrolled anywhere while you talk.",
    );
  }
  // What this conversation is anchored on. A chat-span aside's anchor is words
  // out of a reply, not out of the book, so it is named for what it is; every
  // other anchored conversation — a mark thread, an aside drawn on the page — is
  // a marked passage and says so.
  //
  // Said without pointing at a message. The reader goes on talking here and this
  // block is rebuilt every turn, so "your last answer" would be a different
  // answer by the second one, and the message the span came out of may not be in
  // the replayed history at all.
  if (ctx.aside?.from === "chat") {
    position.push(
      `- The subject of this side conversation, taken by the reader out of something you`,
      `  wrote earlier in the lesson: "${ctx.selectionText.trim()}"`,
    );
  } else if (!bookLevel || ctx.aside) {
    position.push(`- Marked passage: "${ctx.selectionText.trim()}"`);
    if (ctx.selectionComment && ctx.selectionComment.trim()) {
      position.push(`- The user's note on it: "${ctx.selectionComment.trim()}"`);
    }
  }
  push(position.join("\n"));

  // Next to the passage, because it is the passage in its place: the page it was
  // marked on and the page either side, whole. Rides wherever the page is the
  // passage's rather than whatever the reader has open — the same test as the
  // page line above. A chat-span aside's span came out of a reply, so the pages
  // around the reader's scroll position have nothing to do with it.
  if (!bookPage) push(ctx.markedPages);
  if (ctx.fulltextAvailable === false) {
    push(
      [
        "Note: the full text of this book is not machine-readable, so you can't page",
        "through it or search it. Work from what is above and what the user tells you.",
      ].join("\n"),
    );
  }

  push(ctx.supplements);
  push(ctx.figureCatalog);
  push(ctx.observations);
  push(ctx.prepStatus);
  push(ctx.pageWindow);
  push(languageInstruction(ctx.aiLanguage ?? "auto"));
  // Last, so it is the nearest thing to the reader's question (docs/09).
  push(ctx.loaded);

  return blocks.join("\n\n");
}

