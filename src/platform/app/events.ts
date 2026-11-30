// Local event log (M8): one JSONL file per topic under AppData
// (events-<topicId>.jsonl), append-only, local only — it never leaves the
// device. Payloads are ids and numbers, never message or passage text.
// The append is injected so the format and logger run headless in tests.
// This is the one write in the app that is not atomic: an O_APPEND of one short
// line is already all-or-nothing, and the atomic writer would have to rewrite
// the whole log to add a line.

import { appData } from "./appdata";
import { isTauri } from "./host";

// The talk- names are the old word, deliberately: this object is a retell now,
// but these strings are already written into every events-<topicId>.jsonl on
// both of the reader's devices, the file is append-only, and the distillation
// sweeps read them back (memory/live/sweeps.ts). Renaming them would
// make every retell that has already happened invisible.
export type EventType =
  | "classroom-toggle" // { on: boolean }
  | "talk-start" // { retellId, materials } — a retell was started (docs/31)
  | "talk-open" // { retellId } — a retell was opened from the topic's list
  | "citation-click" // { kind: "page", page } | { kind: "paper", slug }
  | "page-nav" // { from, to, dwellMs } — dwell is time spent on the previous page
  // { threadId, book, aside? } — a conversation opened. `book` is the top-bar
  // entry's one per-book thread; `aside` is on a side conversation only, and
  // says which door its span came in by ("chat" | "mark", docs/03).
  | "call-start"
  | "call-end" // { threadId } — hangup
  | "thread-delete" // { threadId, book } — conversation deleted (and its mark, if any)
  // A pass that finished. `trigger` is what set it going (hangup, trim, timer,
  // startup, foreground, book-switch, talk-exit). A transcript pass carries the
  // threadId, a silent-marking pass the bookId, a retell's pass (docs/31) also
  // the retellId. Lines written before 2026-09-25 also carry a retell's
  // `messages` (how many it covered), and label every retell pass "talk-exit".
  | "distill-run" // { trigger, threadId?, bookId?, created, updated, deleted, retellId? }
  // A distillation pass that did not finish, so nothing was observed and its
  // cursors did not advance. `stage` is how far it got and `reason` is the one
  // category the failure sorts into; `outcome` is the sub-agent's
  // (src/legion/subagent) and is null when the pass never reached a run. `from`/`to`
  // are the message indexes the pass would have moved the cursor over and
  // `fromTs`/`toTs` the timestamps at the ends of that stretch — which is the
  // stretch a later pass has to redo. Fields and the classifier are in
  // memory/observations/distill.ts (distillFailurePayload).
  // `errorName`/`errorMessage` are what was actually thrown — the constructor
  // name and the head of the message — because `reason` is a category and every
  // failure it cannot place lands in "unknown". Provider and runtime text only,
  // never a model's.
  | "distill-failed" // { trigger, threadId?, bookId?, retellId?, stage, reason, errorName, errorMessage, outcome, from, to, fromTs, toTs, created, updated, deleted }
  // A profile-guess pass that finished (memory/profile/guess.ts), in events-ai.jsonl
  // rather than a topic's log: the pass looks across every topic at once.
  // `wrote` says whether the guess section actually changed.
  | "guess-run" // { trigger, wrote, guesses, dropped }
  // One that did not, so the profile was left alone and the stamp did not move.
  // `outcome` is the sub-agent's, or a skip reason from before the model ran.
  // `errorName`/`errorMessage` as on `distill-failed`, and for the same reason.
  | "guess-failed" // { trigger, outcome, errorName?, errorMessage? }
  // A night of dream (memory/dream/run.ts), in events-ai.jsonl rather than a
  // topic's log for the same reason as the guess pass: it reads every topic at
  // once. Counts only — what was written is on disk in statements.json, and the
  // observations it read are the reader's own words. `outcome` is one of
  // no-change / merged / failed, and is what decided whether the waterline moved.
  | "dream-run" // { outcome, candidates, written, dropped, errorName?, errorMessage? } — the last two on "failed" only
  // Where a briefing run's wall clock went, in events-info.jsonl rather than a
  // topic's log: a briefing belongs to no book. One line per source as it is
  // discovered, then one per funnel phase (docs/35) — so "why did that take four
  // minutes" is answerable both by source and by stage.
  | "info-collect" // { source, ms, items, ok } — one source's discovery
  | "info-poll" // { ms, sources, added, pool } — one background collection cycle
  | "info-discover" // { ms, sources, items, pooled }
  | "info-screen" // { ms, items, batches, kept, dropped, cappedOut }
  | "info-material" // { ms, items, fetched }
  | "info-analyze" // { ms, cables, ok } per room, then { ms, cables, labs, analyzed }
  | "prep-status" // { slug, status }
  | "notes-run" // { phase: "start" | "done" | "failed" }
  | "notes-chapter-regenerate" // { index }
  // The reader opened the Prep tab. Its old name was "notes-tab-open", from
  // when the two kinds of prep material had a tab each.
  | "prep-tab-open" // {}
  // The reader opened a topic's AI observations. The one face of the observation
  // machinery they can look at, and until this line nothing said whether they
  // ever did.
  | "observations-open" // {}
  // One attempt at reading a model's machine-readable output, in
  // events-ai.jsonl rather than a topic's log. See structured-output.ts for the
  // fields and for why it has no topic.
  | "structured-parse"
  // What prompt caching did on one model turn, in the same log and for the same
  // reason: a turn belongs to a face of the app, not to a book. See
  // cache-telemetry.ts for the fields and for why the gap to the previous turn
  // on the same thread is one of them.
  | "prompt-cache"
  // A reading turn that rendered the pages around the reader's highlight and
  // sent them as images (reading/figures/page-window.ts), in events-ai.jsonl
  // beside the cache line. `tokens` is what the pictures cost the request, which
  // is the number that decides whether the gate is drawn in the right place;
  // `sent` is false when the budget ladder took the window back off the call
  // after it was rendered.
  | "page-window" // { thread, gate, anchor, from, to, pages, tokens, px, sent }
  // A PDF opened as a lesson on the phone (docs/71), in events-ai.jsonl for the
  // same reason: it belongs to a face of the app, not to a book. `ms` is the
  // whole sequence and `extractMs` the pdf.js pass inside it (null when the
  // full text was already cached) — read against `pages`, that pair is what
  // says whether reading a paper on a phone is a wait or a stall.
  | "lesson-open"; // { cached, downloaded, pages, status, chapters, ms, extractMs }

// The reserved topic id the briefing's timing lines are filed under:
// events-info.jsonl. Topic ids are UUIDs, so this cannot collide with one —
// same arrangement as the "ai" id in structured-output.ts.
export const INFO_EVENT_TOPIC = "info";

export type EventPayload = Record<string, string | number | boolean | null>;

// One event as a single JSON line (newline-terminated).
export function formatEventLine(type: EventType, payload: EventPayload, ts: number): string {
  return JSON.stringify({ ts, type, ...payload }) + "\n";
}

export type AppendFn = (topicId: string, line: string) => Promise<void>;

// A logger over an injected append. Fire-and-forget: instrumentation must never
// break the interaction it observes, so failures only warn.
export function createEventLogger(append: AppendFn, now: () => number = Date.now) {
  return (topicId: string, type: EventType, payload: EventPayload = {}): void => {
    void append(topicId, formatEventLine(type, payload, now())).catch((e) =>
      console.warn("failed to append event", e),
    );
  };
}

// Outside Tauri (unit tests, the plain-browser dev server) there is no AppData
// to append to. Dropping the line beats warning once per event, now that the
// unattended pipelines log one on every structured parse.
async function tauriAppend(topicId: string, line: string): Promise<void> {
  if (!isTauri()) return;
  await appData.appendText(`events-${topicId}.jsonl`, line);
}

export const logEvent = createEventLogger(tauriAppend);
