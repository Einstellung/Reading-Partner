// Distillation (docs/02 part 2, write side): a silent sub-agent run over a
// finished conversation's transcript that curates the topic's observations
// through the observation tools. Triggered on hangup, with a fallback when the
// replayed history is trimmed (see live.ts / App).
//
// This was the codebase's first isolated silent run and predates the capability
// that now describes the shape (docs/25). It runs on `runSubagent` for the three
// things it used to lack: a failed pass says so instead of being swallowed, a
// pass can be cancelled, and the one thing that crosses back out of the run —
// the model's final text — has a cap on it rather than happening to be harmless.
//
// The turn is still injected (SubagentTurnFn), so every test here runs with no
// provider, no credentials and no network.

import type { AgentTool } from "../../legion/durable/contract";
import {
  runSubagent,
  type SubagentDefinition,
  type SubagentFailure,
  type SubagentModel,
  type SubagentOutcome,
  type SubagentTurnFn,
} from "../../legion/subagent";
import { httpStatusFromMessage } from "../../ai/provider-failure";
import type { FailureReport } from "../../platform/account/failures";
import type { EventPayload } from "../../platform/app/events";
import { errName } from "../../platform/std/errors";
import { clipLine } from "../../platform/std/text";
import type { ObservationAdapter } from "./adapter";
import { resolveMessageAnchor } from "./anchors";
import { localDate, parseIndexLine } from "./files";
import type { ObservationMeta } from "./store";
import type { TopicObservations } from "./recall";
import {
  buildObservationTools,
  type AnchorVerifier,
  type ObservationWriteAction,
  type WriteRejection,
  type WriteRelationOutcome,
} from "./tools";
import { buildTranscript, renderTranscript, type TranscriptLine } from "./transcript";
import type { EvidenceDates } from "./types";

export interface DistillMessage {
  // The message's own id, carried through every narrowing between the thread
  // file and the transcript so the anchor written down names one turn and not
  // two (anchors.ts). Absent on messages stored before ids existed.
  id?: string;
  role: "user" | "ai";
  text: string;
  ts: number;
  // Which thread this message is actually stored in, stamped where a unit is
  // flattened (arrears.ts). Absent on a single-thread transcript, where it is
  // the pass's own threadId. Never read off the unit instead — see transcript.ts.
  threadId?: string;
}

// A mark the reader made on the book, reduced for distillation. Most are made
// silently (no conversation); the distiller looks for a pattern across them.
export interface DistillAnnotation {
  id: string;
  page: number | null; // 1-based
  text: string; // selected passage
  comment?: string; // the reader's note, if any
  createdAt: number; // ms epoch, for the "since last distillation" filter
}

// --- when the evidence happened ---

// The calendar days a pass's evidence spans, on the reader's own clock. Owned
// by types.ts, because the same span is what an observation is dated by.
export type { EvidenceDates };

function stampSpan(stamps: readonly number[]): { lo: number; hi: number } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const ts of stamps) {
    // Guards the rows written before messages carried a timestamp, and anything
    // a corrupt file hands back: an unusable stamp is dropped rather than
    // formatted into 1970.
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (ts < lo) lo = ts;
    if (ts > hi) hi = ts;
  }
  return hi < 0 ? null : { lo, hi };
}

// The days a pass's evidence covers, from the evidence's own timestamps — a
// message's ts, a mark's createdAt. Null when nothing carries a usable one, in
// which case the pass says nothing about when it happened.
//
// Every distiller used to date its evidence by the clock the pass ran on, which
// is a different day whenever the arrears sweep is the trigger: the sweep comes
// back to a thread every half hour for as long as it is owed, so a conversation
// gets read days after it happened. Measured on one library: 18 of 32 anchored
// observations carried a date the conversation behind them did not have, the
// worst off by 16 days, and one of them was read out to the reader as fact.
export function evidenceDates(stamps: readonly number[]): EvidenceDates | null {
  const span = stampSpan(stamps);
  return span === null ? null : { first: localDate(span.lo), last: localDate(span.hi) };
}

// A span as a prompt writes it: one date when the evidence is all from one day.
export function formatEvidenceSpan(dates: EvidenceDates): string {
  return dates.first === dates.last ? dates.first : `${dates.first} to ${dates.last}`;
}

// The dating rule the three distillers share, as prompt lines. `what` names the
// evidence in the words of that pass ("conversation", "stretch of marks").
//
// An observation is dated by the LAST covered day, because an observation states
// what is true of the reader now — stuck on this, has reached that — and the
// newest evidence is when that was last true; dating it by the first message
// would backdate a state the conversation only arrived at at the end. The first
// day is named as well when the evidence crosses days, so a thread the sweep
// picked up after a week reads as a span instead of being pinned to its final
// afternoon.
export function datingRule(what: string, dates: EvidenceDates | null): string[] {
  if (dates === null) {
    return [
      `- Write absolute dates, and only dates this ${what} gives you; never a`,
      '  relative one ("recently", "last week"). Do not date anything by the day',
      "  this pass runs — that is not the day the reader was here.",
    ];
  }
  const when =
    dates.first === dates.last
      ? `happened on ${dates.first}`
      : `runs from ${dates.first} to ${dates.last}`;
  return [
    `- The ${what} below ${when}. Date what you observe by that, never by the day`,
    "  this pass runs — it can be weeks later. Where the reader stands at the end",
    `  of it is dated ${dates.last}. Absolute dates only, never "recently".`,
  ];
}

export interface DistillInput {
  topicName: string;
  // The book the conversation was about (library.ts content hash), stamped onto
  // whatever this pass writes (record/types.ts). Absent on a pass with no one
  // book behind it.
  bookId?: string;
  bookName: string;
  threadId: string;
  annotationId: string;
  page: number | null; // 1-based, where the thread's mark sits
  markedText: string;
  messages: DistillMessage[];
  // The current observation index, as the index file has it. Numbered for the
  // prompt (numberIndex) — the numbers are what "same-as" points at.
  indexText: string;
  // What is already held about this reader, for the three-way judgement every
  // create makes (docs/48). Read by the caller, because a statement is not
  // scoped to a topic and this file does no I/O. Empty is the ordinary state
  // before dream has written any.
  statements?: readonly DistillStatement[];
  // When the transcript below happened, from the messages' own timestamps. Null
  // when none of them carries one.
  dates: EvidenceDates | null;
  // The reader's silent marks since the last distillation, already filtered and
  // capped by selectSilentMarks. Empty (or absent) when there are none.
  silentMarks?: DistillAnnotation[];
  // True when the marks were capped, so the prompt says the list is partial.
  silentMarksCapped?: boolean;
}

// Trim a mark snippet so a long highlight doesn't blow up the prompt.
function clip(text: string, max = 160): string {
  return clipLine(text, max);
}

// The reader's marks created strictly after `since` (null = all), keeping only
// ones with text or a note, newest first, capped. `cursor` is where the caller
// moves the book's mark cursor to once the pass finishes. Pure — unit-tested.
//
// When the cap bites the batch is the OLDEST `cap` of them, not the newest. The
// cursor is one timestamp and the next pass only looks at marks newer than it,
// so whatever is left over has to be newer than every mark in the batch —
// otherwise the cursor steps over it and no pass ever looks at that mark again.
// Taking the newest 40 of a backlog of 300 and stamping the cursor with the
// newest of them wrote off the other 260 in one go: the highlights stay on the
// page, but the app has stopped noticing them. Draining from the oldest end
// costs a pass per 40 and reaches all of them.
//
// `cap` is a target rather than a limit, because a cursor is one millisecond and
// the batch therefore has to end between two of them: marks sharing a timestamp
// go in the same batch or the ones above the cut sit behind a cursor equal to
// their own createdAt, where `> since` never selects them again.
export function selectSilentMarks(
  annotations: DistillAnnotation[],
  since: number | null,
  cap = 40,
): { marks: DistillAnnotation[]; capped: boolean; cursor: number | null } {
  const fresh = annotations
    .filter((a) => (since === null ? true : a.createdAt > since))
    .filter((a) => a.text.trim() !== "" || (a.comment ?? "").trim() !== "")
    .sort((a, b) => b.createdAt - a.createdAt);
  // fresh is newest-first, so the tail is the oldest `cap` and marks[0] is the
  // newest mark this batch covers — the only safe place for the cursor.
  let start = Math.max(0, fresh.length - cap);
  // Then down past anything sharing that mark's timestamp, so the cut lands
  // between milliseconds. An overlong batch costs prompt; a cut through a tie
  // costs the marks above it for good.
  while (start > 0 && fresh[start - 1].createdAt === fresh[start].createdAt) start--;
  const marks = fresh.slice(start);
  // Capped means something was left over for a later pass, which after the walk
  // is not the same question as `fresh.length > cap`.
  return { marks, capped: start > 0, cursor: marks.length > 0 ? marks[0].createdAt : null };
}

// One bullet per mark: page, the passage, the reader's note. Shared by the two
// prompts that list marks.
function markLines(marks: DistillAnnotation[]): string[] {
  return marks.map((a) => {
    const head = a.page !== null ? `p${a.page}` : "—";
    const quote = a.text.trim() ? `"${clip(a.text)}"` : "(no selected text)";
    const note = (a.comment ?? "").trim() ? ` — note: ${clip(a.comment!, 80)}` : "";
    return `- [${a.id}] ${head}: ${quote}${note}`;
  });
}

// The silent-marks block for the user message, or "" when there are none. Framed
// as a pattern signal, with annotation ids so an observation can anchor to them.
export function formatSilentMarks(marks: DistillAnnotation[], capped: boolean): string {
  if (marks.length === 0) return "";
  const lines = [
    "Marks the reader made since the last distillation, most made silently (no",
    "conversation). Look for a PATTERN across them, not one-off details:",
  ];
  if (capped) {
    lines.push(`(the ${marks.length} oldest of a longer backlog; the rest follow in a later pass)`);
  }
  return [...lines, ...markLines(marks)].join("\n");
}

// The day each mark was made, by annotation id, on the reader's own clock. What
// dates an observation the model anchored to marks: a mark carries its own
// createdAt, and the pass that reads it may be weeks later (tools.ts). Marks
// with an unusable stamp are left out rather than dated to 1970 — the same
// guard stampSpan applies.
export function markDates(marks: readonly DistillAnnotation[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of marks) {
    if (Number.isFinite(a.createdAt) && a.createdAt > 0) out.set(a.id, localDate(a.createdAt));
  }
  return out;
}

// Where a book's marks had been folded in to. Per book, falling back to the
// topic-wide stamp left by the versions that had only that (store.ts).
export function markCursor(meta: ObservationMeta, bookId: string): number | null {
  return meta.distilledMarks?.[bookId] ?? meta.lastAnnotationDistillAt;
}

// --- the two numbered lists a pass writes against ---

// One statement as a distillation pass needs to see it. Structural rather than
// imported from memory/statements for the reason transcript.ts keeps
// TranscriptMessage structural: statements read observations and never the
// other way round (tests/layering.test.ts), so the type crosses the seam by
// shape and the value is handed in by the caller that does the reading.
export interface DistillStatement {
  id: string;
  kind: string;
  text: string;
  lastSupported: string;
  // A superseded statement is not what is held about the reader any more; it is
  // how its evidence was read at the time. It is not printed and cannot be
  // pointed at.
  supersededBy?: string;
}

// The statements a pass may point at, numbered. The numbers are the only handle
// the model is given on them — the same rule the transcript follows, and for
// the same reason: an id it is asked to copy is an id it can invent.
export function formatStatements(
  statements: readonly DistillStatement[],
): { text: string; ids: string[] } {
  const standing = statements.filter((s) => !s.supersededBy);
  const ids = standing.map((s) => s.id);
  const text = standing
    .map((s, i) => `[${i + 1}] (${s.kind}, last supported ${s.lastSupported}) ${s.text}`)
    .join("\n");
  return { text, ids };
}

// The observation index with a number in front of every entry. The line itself
// is left exactly as the index file has it — the id is still printed, because
// an observation's body names other observations by id and that is the copy
// that has to keep working.
export function numberIndex(indexText: string): { text: string; ids: string[] } {
  const ids: string[] = [];
  const text = indexText
    .split("\n")
    .map((line) => {
      const entry = parseIndexLine(line);
      if (!entry) return line;
      ids.push(entry.id);
      return `[${ids.length}] ${line.trim()}`;
    })
    .join("\n")
    .trim();
  return { text, ids };
}

// What a pass's writes did, for the event log. Counts only: an event carrying
// an observation's text would put the reader's record in a file nothing prunes.
export interface RelationCounts {
  new: number;
  "predicted-by": number;
  contradicts: number;
  "same-as": number;
}

export type RejectionCounts = Record<WriteRejection, number>;

export function emptyRelationCounts(): RelationCounts {
  return { new: 0, "predicted-by": 0, contradicts: 0, "same-as": 0 };
}

export function emptyRejectionCounts(): RejectionCounts {
  return { "bad-index": 0, "unresolved-anchor": 0, "unresolved-mention": 0 };
}

// What a pass counts while it runs. One object rather than two closures so a
// pass that ends half-way still reports what it had done by then — the writes
// are already on disk.
function newTally() {
  const counts = {
    created: 0,
    updated: 0,
    deleted: 0,
    relations: emptyRelationCounts(),
    rejected: emptyRejectionCounts(),
  };
  return {
    counts,
    write(action: ObservationWriteAction, relation?: WriteRelationOutcome): void {
      if (action === "create") counts.created++;
      else if (action === "delete") counts.deleted++;
      else counts.updated++;
      if (relation) counts.relations[relation]++;
    },
    reject(reason: WriteRejection): void {
      counts.rejected[reason]++;
    },
  };
}

// The id gate's anchor half, built from what the pass printed. A mark is real
// if it was listed; a message anchor is real if it resolves against the
// transcript this pass is reading (anchors.ts), which is the only conversation
// it was shown.
function anchorVerifier(
  annotationIds: readonly string[],
  messages: readonly DistillMessage[],
  threadId?: string,
): AnchorVerifier {
  const marks = new Set(annotationIds.filter((id) => id));
  return {
    annotation: (id) => marks.has(id),
    message: (anchor) => resolveMessageAnchor(anchor, messages, threadId) !== undefined,
  };
}

export interface DistillDeps {
  // One sub-agent turn, run to completion. live.ts backs it with the app's
  // provider; tests script it over the real agent loop.
  run: SubagentTurnFn;
  // Cancels the pass. Neither trigger point owns one today — see live.ts, where
  // the reason each of them cannot is written down.
  signal?: AbortSignal;
  // The model the pass runs on. Resolved by the caller because only it knows
  // which of the app's thinking settings a silent turn of the reader's own
  // conversation belongs to.
  model?: SubagentModel;
  // The reader's other topics, for the search this pass is handed (tools.ts).
  // Threaded in for the contradictions: two topics on the owner's store held
  // opposite records of the same reader — a reinforcement-learning background
  // in one, no reinforcement-learning vocabulary in the other — and it is the
  // distiller that writes those, so it is the distiller that has to be able to
  // see the other one before it writes the next. It still only writes here.
  //
  // Absent in every test and in any caller with no topic list, and then the
  // pass runs exactly as it did.
  otherTopics?: () => Promise<readonly TopicObservations[]>;
  // Where a create's relation lands: the two statement edges (memory/statements
  // store). Injected for the same reason the statements themselves are — this
  // file does no I/O — and only ever called when a statement was printed, which
  // it can only have been if the caller read them.
  statementEdges?: {
    addEvidence(statementId: string, observationIds: readonly string[]): Promise<unknown>;
    addContradiction(statementId: string, observationId: string): Promise<unknown>;
  };
}

// The edges a pass writes. A pass given statements to point at but no writer
// behind them would drop the edge it told the model it had recorded, so the
// stand-in refuses instead of doing nothing.
function statementEdgesOf(deps: DistillDeps): NonNullable<DistillDeps["statementEdges"]> {
  return (
    deps.statementEdges ?? {
      async addEvidence() {
        throw new Error("no statement writer is mounted on this pass");
      },
      async addContradiction() {
        throw new Error("no statement writer is mounted on this pass");
      },
    }
  );
}

export interface DistillResult {
  created: number;
  // Observations whose evidence grew (same-as). Counted here rather than in a
  // field of its own because every caller of this asks the same question of it
  // — did anything about this topic change — and the relation breakdown below
  // is what answers the finer one.
  updated: number;
  deleted: number;
  // How the writes stood to what was already held, and what the id gate
  // refused. Both are counts, never text.
  relations: RelationCounts;
  rejected: RejectionCounts;
  // Whether the pass finished. False means the sub-agent gave up or the call did
  // not complete, and the caller must not advance its distillation timestamps:
  // the next trigger has to be able to redo this transcript.
  //
  // Returned rather than thrown. A pass has six ways to not finish and a caller
  // that had to tell them apart by catching would get one of them wrong; the
  // counts also matter on a pass that failed half-way, because the writes it did
  // make are already on disk.
  ok: boolean;
  outcome: SubagentOutcome;
  // The length of the task text the sub-agent was sent, in characters: the
  // pass's input size for a failure report (docs/platform/723).
  taskChars: number;
  // The sub-agent's own sentence about why the pass did not finish. Set only when
  // ok is false, and this is the only use the brief's text has here: a pass that
  // did finish ends with the word "done" (the prompt asks for it) and its product
  // is the observation writes, so that text is discarded. Do not start relaying
  // it — there is no reader-facing place for a bookkeeping message.
  failure?: string;
  // What the call that did not complete was, when that is what happened: the
  // error's name and message, neither of them a model's words. The line the
  // caller writes carries these; `failure` above never goes near a log.
  cause?: SubagentFailure;
}

// --- what a failed pass records ---

// Which stretch of evidence a pass covered: indexes [from, to) — `from` is the
// cursor the pass started at, `to` is how far it would have moved it — and the
// timestamps at the ends of that stretch. A marks pass has no index cursor of
// that kind and reports 0 with the size of its batch.
//
// It is on the failure line and not only on the success line because the failure
// line is the one that answers "which conversation is still not folded in": a
// failed pass leaves the cursor where it was, so this is the stretch that will be
// redone, and until now nothing on disk said which stretch that was.
export interface DistillCoverage {
  from: number;
  to: number;
  fromTs: number | null;
  toTs: number | null;
}

export function distillCoverage(stamps: readonly number[], from: number): DistillCoverage {
  const span = stampSpan(stamps);
  return { from, to: from + stamps.length, fromTs: span?.lo ?? null, toTs: span?.hi ?? null };
}

// Where a pass stopped. Two values, because from outside a pass only two are
// distinguishable: "run" is the sub-agent run reporting that it did not finish,
// "setup" is anything the pass threw around that run — resolving the provider,
// reading the store, writing the cursors back. Which of those three a "setup"
// was is in the reason ("no-provider", "storage").
export type DistillFailureStage = "setup" | "run";

// Why it stopped, in the few piles that want different fixes. Coarse on purpose:
// the question this answers is "were ten failures in a row ten of the same
// thing", which a free-text sentence cannot be sorted by — and a free-text
// sentence is also the one thing that must not go in this log, since a model's
// own account of a failure can quote what it was reading.
export type DistillFailureReason =
  | "no-provider" // nothing configured to call
  | "network" // the request never completed: offline, DNS, timeout, reset
  | "auth" // credentials rejected
  | "rate-limit" // the provider pushed back
  | "context" // a round outgrew the model's context window
  | "turn-cap" // spent its turn or budget allowance without finishing
  | "refused" // the model declined
  | "no-evidence" // the model answered with no successful tool call behind it
  | "parse" // the model's output could not be read
  | "storage" // a read or write under AppData failed
  | "unknown";

// Matched against the error's own message, in this order: the earlier patterns
// are the ones whose words also appear inside the later ones.
const REASON_PATTERNS: [RegExp, DistillFailureReason][] = [
  [/no (default )?ai provider|no provider|not configured/i, "no-provider"],
  [/context (window|length)|maximum context|too many tokens|prompt is too long/i, "context"],
  [/\b(429|529)\b|rate.?limit|too many requests|overloaded|quota|capacity/i, "rate-limit"],
  [/\b(401|403)\b|unauthori[sz]ed|api ?key|credential|authentication|token (has )?expired/i, "auth"],
  [
    /network|fetch failed|failed to fetch|econn|etimedout|enotfound|epipe|socket|timed? ?out|offline|dns/i,
    "network",
  ],
  [/os error|no such file|permission denied|read-only file system|enospc|forbidden path/i, "storage"],
  [/json|unexpected token|malformed|does not match the schema|could not parse|invalid response/i, "parse"],
];

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return typeof error === "string" ? error : "";
}

// The category the patterns give an error's own text ("Name: message").
export function classifyFailureText(text: string): DistillFailureReason {
  for (const [pattern, reason] of REASON_PATTERNS) if (pattern.test(text)) return reason;
  return "unknown";
}

// One category for a failure, from the sub-agent's outcome when there is one and
// from the error's own message when there is not. The message itself is read here
// and goes no further.
export function classifyDistillFailure(input: {
  outcome?: SubagentOutcome;
  error?: unknown;
}): DistillFailureReason {
  switch (input.outcome) {
    case "out-of-context":
      return "context";
    case "out-of-turns":
    case "out-of-budget":
      return "turn-cap";
    case "refused":
      return "refused";
    case "no-evidence":
      return "no-evidence";
    default:
      break;
  }
  return classifyFailureText(errorText(input.error));
}

export interface DistillFailureInput {
  stage: DistillFailureStage;
  // The sub-agent's outcome, when the pass got as far as a run.
  outcome?: SubagentOutcome;
  // What was thrown, when it did not.
  error?: unknown;
  // What the run reported when it did not complete (SubagentFailure). Set only
  // for outcome "failed", which is the one outcome whose text is the provider's
  // or this app's own rather than a model's.
  cause?: SubagentFailure;
  coverage?: DistillCoverage | null;
  // Writes the pass managed before it stopped. They are already on disk.
  counts?: { created: number; updated: number; deleted: number };
}

// How much of an error message the failure line carries. Long enough for a
// provider's sentence and the code in it, short enough that nothing composed can
// hide in the tail.
export const FAILURE_MESSAGE_CAP = 200;

// The error's own identity, for the failure line: what was thrown and what it
// said. Never a model's words — an error here was raised by a provider, by pi,
// or by this app's own code. The outcomes whose message a model wrote are held
// off structurally rather than by convention: only a run that did not complete
// at all ("failed"), or a pass that never reached a run (no outcome), has an
// error of its own to name.
export function failureIdentity(input: {
  outcome?: SubagentOutcome;
  error?: unknown;
  cause?: SubagentFailure;
}): {
  name: string | null;
  message: string | null;
} {
  if (input.outcome !== undefined && input.outcome !== "failed") {
    return { name: null, message: null };
  }
  if (input.cause) {
    return { name: input.cause.name, message: input.cause.message.slice(0, FAILURE_MESSAGE_CAP) };
  }
  const e = input.error;
  if (e === undefined) return { name: null, message: null };
  if (e instanceof Error) {
    return { name: errName(e), message: e.message.slice(0, FAILURE_MESSAGE_CAP) };
  }
  return { name: typeof e, message: String(e).slice(0, FAILURE_MESSAGE_CAP) };
}

// The fields of a `distill-failed` line that describe the failure itself; the
// caller adds which thread or book it was and what triggered it. Ids, numbers,
// and the error's own name and message — no transcript, no observation text, and
// nothing the model wrote, including its account of its own failure.
export function distillFailurePayload(input: DistillFailureInput): EventPayload {
  const c = input.coverage ?? null;
  const identity = failureIdentity(input);
  return {
    stage: input.stage,
    reason: classifyDistillFailure(input),
    errorName: identity.name,
    errorMessage: identity.message,
    outcome: input.outcome ?? null,
    from: c?.from ?? null,
    to: c?.to ?? null,
    fromTs: c?.fromTs ?? null,
    toTs: c?.toTs ?? null,
    created: input.counts?.created ?? null,
    updated: input.counts?.updated ?? null,
    deleted: input.counts?.deleted ?? null,
  };
}

// A failed pass as a row for the backend (docs/platform/723): where it stopped,
// its category, the error's name and the status its text states, the model, and
// how much material the pass was sent. The message itself stays on the device.
// The category also reads a run's cause, which the event line's `reason` does
// not, so a provider error that reached the run is sorted rather than left
// "unknown".
export function distillFailureReport(
  input: DistillFailureInput & {
    model: { providerId: string; modelId: string } | null;
    inputChars: number | null;
    occurredAt: number;
  },
): FailureReport {
  const identity = failureIdentity(input);
  let code = classifyDistillFailure(input);
  if (code === "unknown" && identity.name !== null && identity.message !== null) {
    code = classifyFailureText(`${identity.name}: ${identity.message}`);
  }
  return {
    job: "distill",
    stage: input.stage,
    code,
    errorName: identity.name,
    httpStatus: identity.message === null ? null : httpStatusFromMessage(identity.message),
    provider: input.model?.providerId ?? null,
    model: input.model?.modelId ?? null,
    inputChars: input.inputChars,
    occurredAt: input.occurredAt,
  };
}

// What a pass's writes did, as the flat fields an event line takes: how the
// observations it wrote stood to what was already held, and what the id gate
// turned away, by reason. Both are what the gate and the relation are for — one
// says the reader is being read as expected or not, the other says how often the
// model is pointing at things that are not there — and neither can be recovered
// from the observations afterwards.
export function distillWritePayload(result: {
  relations: RelationCounts;
  rejected: RejectionCounts;
}): EventPayload {
  return {
    relNew: result.relations.new,
    relPredictedBy: result.relations["predicted-by"],
    relContradicts: result.relations.contradicts,
    relSameAs: result.relations["same-as"],
    refusedBadIndex: result.rejected["bad-index"],
    refusedAnchor: result.rejected["unresolved-anchor"],
    refusedMention: result.rejected["unresolved-mention"],
  };
}

// The sub-agent's name, which is what its honest-failure sentences are about
// ("The observation_distiller sub-agent could not complete: …"). Lowercase with
// underscores, like every other tool name in the app (docs/24).
export const DISTILL_AGENT_NAME = "observation_distiller";

// Model turns one pass may spend: read the index, make its observation_update calls,
// finish. The same cap the agent loop's default gave this pass before it moved
// onto the capability, kept rather than dropped to the capability's 6 because
// nobody is waiting on a background pass and a curation run that reads before it
// writes uses more turns than a lookup.
export const DISTILL_MAX_ROUNDS = 8;

// Tokens the final text may occupy. Nothing reads it, so the cap exists to bound
// what a run can hand back at all; it is low because the contract prompt derives
// its word limit from this number and the expected answer is one word.
export const DISTILL_BRIEF_TOKENS = 200;

// The distiller as a sub-agent definition: the prompt, the tools and the caps are
// the observation domain's, the loop and the failure mapping are the capability's.
//
// `evidence` is "optional", and this is the one field here that would do real
// damage at its default. The default is "required" as soon as tools are mounted,
// because a sub-agent given a search tool exists precisely because the answer is
// not in the model's memory, so an answer with no successful tool call behind it
// is invented. Distillation is not a lookup. Its prompt says outright that a
// short or shallow conversation may yield nothing worth keeping and that making
// no tool call at all is a fine outcome — so the correct pass over a thin
// conversation calls nothing. Under "required" every one of those would come back
// "no-evidence", be recorded as a failed pass, and hold the timestamps back, so
// the next trigger would distil the same transcript again and again.
export function buildDistillAgent(
  input: DistillInput,
  tools: AgentTool[],
  model?: SubagentModel,
): SubagentDefinition {
  return {
    name: DISTILL_AGENT_NAME,
    // Never mounted as a tool: no parent model chooses to distil, the app does,
    // on hangup and on a trimmed history. Nothing reads these two lines, and the
    // label is here because the type asks for one — no progress is subscribed to,
    // since a silent pass has nothing to show the reader.
    description: "Curate this topic's observations from a finished conversation.",
    label: "Distilling observations",
    systemPrompt: buildDistillSystemPrompt(input),
    tools,
    maxRounds: DISTILL_MAX_ROUNDS,
    model,
    evidence: "optional",
    codemode: false,
    editData: false,
    briefTokenCap: DISTILL_BRIEF_TOKENS,
  };
}

// The block every distillation prompt ends with: what is held about this
// reader, the observation index, and how a write says where it stands between
// them. Shared by the two passes because the write path is one path — only the
// evidence above it differs.
export function relationSection(input: {
  statements?: readonly DistillStatement[];
  indexText: string;
}): string[] {
  const statements = formatStatements(input.statements ?? []);
  const index = numberIndex(input.indexText);
  return [
    "",
    "How to write what you find:",
    "- An observation's text is never rewritten. It says what the evidence said on",
    "  the day it was written. Reading it differently now is a new observation that",
    "  names the old one by its id; the old one stays where it is.",
    "- The same thing happening again is not a second observation: action \"same-as\"",
    "  with the number of the observation that already says it, and your evidence is",
    "  added to that one.",
    "- Delete only what turned out to be wrong.",
    ...(statements.ids.length > 0
      ? [
          "- Every observation you create says how it stands to the statements below:",
          '  relation "predicted-by" with a statement\'s number when that statement already',
          '  led you to expect this, "contradicts" with its number when it goes against one,',
          '  "new" when no statement covers it.',
          "",
          "Held about this reader:",
          statements.text,
        ]
      : ['- Every observation you create is relation "new": nothing is held about this reader yet.']),
    "",
    "Current observation index for this topic:",
    index.text || "(empty)",
  ];
}

export function buildDistillSystemPrompt(input: DistillInput): string {
  // A conversation with no book behind it — a day's briefing, a call about one
  // article (memory/distill/sources.ts). The two rules below name a book, a
  // page and an annotation id, none of which exists here; a prompt that asks for
  // an anchor its input cannot carry gets answered as if the input carried one.
  const bookless = input.bookId === undefined;
  return [
    "You keep a reading companion's observations of its reader. A conversation",
    "with the reader just ended; distill from its transcript what is worth",
    "observing about the reader into this topic's observations, using the",
    "observation tools.",
    "This is a silent background pass: the reader sees nothing. Make your tool",
    'calls, then finish with the single word "done".',
    "",
    "Observation types (one fact per observation):",
    "- reading-position: where the reader is in a material",
    "- stuck-point: something the reader is stuck on or confused by",
    "- understood-concept: something the reader has worked out",
    "- belief: an opinion, question, or hypothesis the reader voiced",
    "- correction: the reader corrected you or the material",
    "",
    "Curation rules:",
    ...datingRule("conversation", input.dates),
    ...(bookless
      ? [
          "- Record only what cannot be re-derived from the material the two of you",
          "  were talking about: the reader's understanding, confusions, beliefs,",
          "  corrections, and what they are following. Do not copy the material's own",
          "  content into an observation.",
          "- Anchor evidence: every observation you create must cite where it came",
          "  from — the transcript line numbers (messageIndices: the [n] printed in",
          "  front of each line). Numbers, not ids: turning a number back into a",
          "  message id is the program's job, not yours.",
        ]
      : [
          "- Record only what cannot be re-derived from the book or the reader's",
          "  annotations: their understanding, confusions, beliefs, corrections, and where",
          "  they are. Do not copy book content or annotation text into an observation.",
          "- Anchor evidence: every observation you create must cite where it came",
          "  from — the annotation id, and the transcript line numbers (messageIndices:",
          "  the [n] printed in front of each line). Numbers, not ids: turning a number",
          "  back into a message id is the program's job, not yours.",
        ]),
    "- A short or shallow conversation may yield nothing worth keeping; making no",
    "  tool call at all is a fine outcome.",
    "- Judge mastery strictly from what the reader actually produced, not from your",
    "  own explanations or encouragement in the transcript. Distinguish four levels",
    "  using `mastery`: `explained-to-reader` (you explained it — never mastery),",
    "  `reader-said-understood` (reader said \"懂了\"/\"got it\" or parroted a formula",
    "  form — never enough to close a stuck-point), `reader-recalled-one-relation`",
    "  (provisional/partial progress — record what remains `unverified`), and",
    "  `verified-transfer` (reader applied the concept accurately on a new example",
    "  or case).",
    "- Close a stuck-point only on the reader's own words: when a reader line",
    "  restates it correctly in their own words or applies it to a new case,",
    "  create an understood-concept naming the stuck-point's id in `resolves`",
    "  (mastery `reader-recalled-one-relation` with what is still untested in",
    "  `unverified`, or `verified-transfer`) and cite that line. Your explanation",
    "  or a bare \"懂了\" closes nothing; leave the stuck-point open.",
    "- A question about what a term or passage means is not a stuck-point by",
    "  itself; record one only when the reader stays confused after an answer.",
    "  Progress (\"grasped it, transfer still to verify\") is an understood-concept,",
    "  never a stuck-point.",
    "- When an analogy or low-dimensional intuition helped the reader, record it in",
    "  `analogy` together with its explicit validity boundary in `analogyBoundary`",
    "  (e.g. 1D dual-ruler shows input/output conversion; in higher dims A⁻¹TA = T",
    "  iff AT = TA, never over-broad \"higher dimensions never cancel\").",
    "- Record book-scoped key anchors in `conceptAnchors` when they matter across",
    "  pages: for math books, `symbol` / `object` / `role`; for papers, `problem`,",
    "  `assumption`, `method`, `evidence`, or `limitation`.",
    "- Semantic check before writing: verify boundary conditions on generalizations",
    "  and keep local/projected quantities distinct from global/total invariants",
    "  (e.g. single-direction projected variance vs invariant total variance).",
    "- Batch independent observation_update calls together in a single turn instead",
    "  of issuing them one per round.",
    ...((input.silentMarks?.length ?? 0) > 0
      ? [
          "- Silent marks: the message below lists marks the reader made since the last",
          "  distillation, most without any conversation. Judge whether they show a",
          "  PATTERN worth recording (what the reader keeps marking, which themes or",
          "  pages they lingered on). If so, write ONE aggregated observation (usually",
          "  understood-concept, belief, or stuck-point, as fits) anchored to those",
          "  annotation ids — never one observation per mark. Recording nothing is fine.",
        ]
      : []),
    ...relationSection(input),
  ].join("\n");
}

export function buildDistillUserMessage(input: DistillInput): string {
  const bookless = input.bookId === undefined;
  const lines = [
    `Topic: ${input.topicName}`,
    bookless ? `Conversation: ${input.bookName}` : `Book: ${input.bookName}`,
    // Omitted rather than filled in with today when the messages carry no usable
    // timestamp: a date the transcript cannot support is the bug this line had.
    ...(input.dates ? [`Conversation date: ${formatEvidenceSpan(input.dates)}`] : []),
    bookless
      ? `Thread ${input.threadId}`
      : `Thread ${input.threadId}, anchored on annotation ${input.annotationId}` +
        (input.page !== null ? ` (page ${input.page})` : ""),
  ];
  if (input.markedText.trim()) lines.push(`Marked passage: "${input.markedText.trim()}"`);
  lines.push("", "Transcript. Cite a message by the [n] in front of it:");
  lines.push(...renderTranscript(buildTranscript(input.messages, input.threadId)));
  const marksBlock = formatSilentMarks(input.silentMarks ?? [], input.silentMarksCapped ?? false);
  if (marksBlock) lines.push("", marksBlock);
  return lines.join("\n");
}

// What one pass brings of its own to the shape below: the prompt it runs, and
// what it printed — hence what it is allowed to cite.
interface ObservationPassSpec {
  bookId?: string;
  indexText: string;
  statements?: readonly DistillStatement[];
  // The transcript this pass rendered, when it has one. Absent on the
  // silent-marks pass, which then gets no message anchors offered at all.
  messageLines?: readonly TranscriptLine[];
  annotationDates: ReadonlyMap<string, string>;
  verify: AnchorVerifier;
  // Takes the tools because they are the ones the tally is wired into, and the
  // agent definition carries them.
  agent(tools: AgentTool[]): SubagentDefinition;
  task: string;
}

// The body both distillation passes share: mount the write tools around a fresh
// tally, run the sub-agent once, and report what it wrote. Rejects only for
// cancellation (StoppedError, raised by the capability); every other way of not
// finishing comes back in `ok`.
async function runObservationPass(
  spec: ObservationPassSpec,
  adapter: ObservationAdapter,
  deps: DistillDeps,
): Promise<DistillResult> {
  const tally = newTally();
  const tools = buildObservationTools(adapter, {
    bookId: spec.bookId,
    ...(spec.messageLines ? { messageLines: spec.messageLines } : {}),
    annotationDates: spec.annotationDates,
    requireAnchor: true,
    ...(deps.otherTopics ? { otherTopics: deps.otherTopics } : {}),
    relations: {
      observations: numberIndex(spec.indexText).ids,
      statements: formatStatements(spec.statements ?? []).ids,
      ...statementEdgesOf(deps),
    },
    verify: spec.verify,
    onWrite: tally.write,
    onReject: tally.reject,
  });
  const brief = await runSubagent(
    {
      definition: spec.agent(tools),
      task: spec.task,
      signal: deps.signal,
    },
    // No quota. A quota stops a parent model from calling the same sub-agent
    // nine times in one reader turn; nothing here is called by a model. The app
    // starts a pass on hangup or on a trim, one at a time per thread (live.ts),
    // so the run gets its own cap outright.
    { run: deps.run },
  );
  // The pass finished when the sub-agent ended a turn of its own accord. The
  // outcome is read rather than `usable`, which asks whether the text may be
  // relayed — a question with no meaning here, since the text is discarded.
  const ok = brief.outcome === "answered";
  return {
    ...tally.counts,
    ok,
    outcome: brief.outcome,
    taskChars: spec.task.length,
    failure: ok ? undefined : brief.brief,
    ...(brief.failure ? { cause: brief.failure } : {}),
  };
}

// One distillation pass over a transcript.
export async function runDistillation(
  input: DistillInput,
  adapter: ObservationAdapter,
  deps: DistillDeps,
): Promise<DistillResult> {
  // The same lines the user message prints, so [n] there and messageIndices
  // here are one numbering. Built twice rather than threaded through, because
  // both are pure functions of the input and a numbering that can drift between
  // the prompt and the tool is the bug this whole change is about. The two row
  // tables below are built the same way, for the same reason.
  const transcript = buildTranscript(input.messages, input.threadId);
  return runObservationPass(
    {
      bookId: input.bookId,
      indexText: input.indexText,
      statements: input.statements,
      messageLines: transcript,
      annotationDates: markDates(input.silentMarks ?? []),
      // The marks this pass printed — the thread's own, and the silent ones
      // listed under the transcript — and the lines it printed. Nothing else was
      // shown, so nothing else can be cited.
      verify: anchorVerifier(
        [input.annotationId, ...(input.silentMarks ?? []).map((m) => m.id)],
        input.messages,
        input.threadId,
      ),
      agent: (tools) => buildDistillAgent(input, tools, deps.model),
      task: buildDistillUserMessage(input),
    },
    adapter,
    deps,
  );
}

// --- one pass over a thread, with the timestamp discipline ---

// What a pass needs of the topic's observation store. Narrow so the discipline
// below runs against a fake fs in tests.
export interface DistillPassStore {
  getMeta(): Promise<ObservationMeta>;
  setMeta(meta: ObservationMeta): Promise<void>;
  readIndexText(): Promise<string>;
}

export interface DistillPassDeps extends DistillDeps {
  store: DistillPassStore;
  adapter: ObservationAdapter;
  now?: () => number;
}

// The thread a pass is about. The live triggers add a topic id on top of this
// (live.ts) to resolve the store, the adapter and the event log.
export interface DistillPassInput {
  topicName: string;
  // The book the conversation was about, stamped onto what the pass writes.
  // Absent on a conversation that hangs off no book — a day's briefing, a call
  // about one article (memory/distill/sources.ts) — which also means the pass
  // has no mark cursor to move and no silent marks to fold in.
  bookId?: string;
  // What to call the conversation: the book's name, or the source's label.
  bookName: string;
  threadId: string;
  annotationId: string;
  page: number | null;
  markedText: string;
  messages: DistillMessage[];
  // The threads `messages` was merged from, when it was merged from more than
  // one — a lesson and the asides pulled out of it (memory/observations/arrears.ts).
  // Each of them carries a cursor over its own messages and this pass moves all
  // of them, so a folded conversation that is later deleted or lost to sync
  // leaves every other cursor still meaning what it meant. Absent is the
  // ordinary single-thread pass.
  parts?: readonly DistillUnitPart[];
  // The book's marks, filtered here against the store's cursor.
  annotations?: DistillAnnotation[];
  // How much new conversation the pass is worth. The whole transcript is still
  // sent — a conversation about one passage is one unit — so this only decides
  // whether to run at all.
  minNewMessages?: number;
  // What is already held about this reader, read by the caller (live.ts) —
  // statements are not scoped to a topic, and nothing in this file does I/O.
  statements?: readonly DistillStatement[];
}

// Why a pass did nothing, when it did nothing. Both are ordinary now that a
// sweep looks at every thread every half hour (arrears.ts).
export type DistillSkip = "no-new-messages" | "reader-silent";

export type DistillPassResult =
  | { ran: false; skipped: DistillSkip }
  | ({ ran: true; coverage: DistillCoverage } & DistillResult);

// What passes have read of one thread (docs/58, docs/59 §5).
//
// `read` is the key of every message a pass read, in thread order. It is the
// cursor since conversation files merge one message at a time: a message
// another device wrote sorts by its stamp, which can put it inside a stretch
// already read, and a count would cover it for good while shifting a read one
// past its end. A set of keys says of each message whether a pass saw it.
//
// `count` is the number versions before this one wrote, and this one still
// writes beside `read` for them. When `read` is absent, or its length is not
// the count (an older version moved the count and dropped the keys, see
// store.ts), the count means what it always meant: the first `count` messages
// in current order, on top of whatever `read` holds.
export interface MessageCursor {
  count: number;
  read?: readonly string[];
}

// A message's key in `read`: its id, else its stamp and role, the same identity
// the merge gives it (messages.ts) with the thread left to the map key.
export function readKey(m: DistillMessage): string {
  return m.id ?? `${m.ts}:${m.role}`;
}

export function messageCursor(meta: ObservationMeta, threadId: string): MessageCursor {
  const count = meta.distilledMessages?.[threadId] ?? 0;
  const read = meta.distilledMessageKeys?.[threadId];
  return read ? { count, read } : { count };
}

// The messages no pass has read yet, in their order. A bare number is a count
// with no keys. A message with an id is also found by its stamp and role, so a
// path that narrowed the id away does not make it new again.
export function unreadMessages<M extends DistillMessage>(
  messages: readonly M[],
  cursor: number | MessageCursor,
): M[] {
  const { count, read } = typeof cursor === "number" ? { count: cursor, read: undefined } : cursor;
  const counted = read === undefined || read.length !== count ? Math.max(count, 0) : 0;
  const keys = new Set(read ?? []);
  return messages.filter(
    (m, i) => i >= counted && !keys.has(readKey(m)) && !keys.has(`${m.ts}:${m.role}`),
  );
}

// The cursor a finished pass leaves over the messages it was handed.
export function cursorOver(messages: readonly DistillMessage[]): { count: number; read: string[] } {
  return { count: messages.length, read: messages.map(readKey) };
}

// A count read the old way, resolved once into keys: every thread among
// `parts` whose cursor is a count with no keys, or with keys it does not match,
// gets the pair its reading stands for now. Pinned, a message the merge later
// sorts into that stretch is not covered by it. Null when every cursor is
// already a pair.
export function resolveCursors(
  meta: ObservationMeta,
  parts: readonly DistillUnitPart[],
): Pick<ObservationMeta, "distilledMessages" | "distilledMessageKeys"> | null {
  const counts: Record<string, number> = {};
  const keys: Record<string, string[]> = {};
  for (const p of parts) {
    const cursor = messageCursor(meta, p.threadId);
    const paired = cursor.read === undefined ? cursor.count === 0 : cursor.read.length === cursor.count;
    if (paired) continue;
    const unread = new Set(unreadMessages(p.messages, cursor));
    const pinned = cursorOver(p.messages.filter((m) => !unread.has(m)));
    counts[p.threadId] = pinned.count;
    keys[p.threadId] = pinned.read;
  }
  if (Object.keys(counts).length === 0) return null;
  return { distilledMessages: counts, distilledMessageKeys: keys };
}

// New messages the reader themselves wrote, not yet read. Empty rows and the
// AI's own half do not count: neither is evidence about the reader, and counting
// them would make every answer look like arrears. Pure — unit-tested.
export function countNewReaderMessages(
  messages: readonly DistillMessage[],
  cursor: number | MessageCursor,
): number {
  return unreadMessages(messages, cursor).filter((m) => m.role === "user" && m.text.trim() !== "")
    .length;
}

// One thread's own messages inside a transcript made of several — a lesson and
// the asides pulled out of it (memory/observations/arrears.ts).
//
// The cursors stay per thread and each one still counts over that thread's own
// messages, which is what they have always meant and what the retell pipeline's
// own cursors in the same map mean (docs/02). A single cursor over the merged
// list would be a number whose meaning changes when one of the threads is
// deleted or lost to sync: the list shrinks under it, and everything it now
// points past is skipped for good.
export interface DistillUnitPart {
  threadId: string;
  messages: DistillMessage[];
}

// How much of such a transcript the reader has said that no pass has folded in
// yet, given where each thread's cursor stands.
export function countNewUnitMessages(
  parts: readonly DistillUnitPart[],
  cursorOf: (threadId: string) => number | MessageCursor,
): number {
  let n = 0;
  for (const p of parts) n += countNewReaderMessages(p.messages, cursorOf(p.threadId));
  return n;
}

// Assemble the input, run the pass, and advance the bookkeeping only if it
// finished. The stamps say what has already been folded into the observations,
// so moving them after a pass that did not write is how a conversation silently
// loses its observations for good.
//
// The message cursor is on disk rather than in memory because the trigger is no
// longer only hangup: the sweep comes back to the same thread every half hour,
// and across restarts (arrears.ts).
export async function runDistillPass(
  input: DistillPassInput,
  deps: DistillPassDeps,
): Promise<DistillPassResult> {
  const now = deps.now ?? Date.now;
  const meta = await deps.store.getMeta();
  // One part per thread whose messages are in this transcript. A pass over one
  // thread is the single-part case and reads exactly as it did before folded
  // units existed.
  const parts: readonly DistillUnitPart[] = input.parts ?? [
    { threadId: input.threadId, messages: input.messages },
  ];
  const cursorOf = (threadId: string): MessageCursor => messageCursor(meta, threadId);
  const fresh = countNewUnitMessages(parts, cursorOf);
  // The stretch the cursors would move over, gathered per part: each thread's
  // cursor is over its own messages.
  const owed = parts.flatMap((p) => unreadMessages(p.messages, cursorOf(p.threadId)));
  // Where the whole unit stands: how much of it is behind its cursors, so
  // "nothing new" can be told from "the reader said nothing".
  const behind = parts.reduce((n, p) => n + p.messages.length, 0) - owed.length;
  // Nothing the reader said → nothing that can't be re-derived from the book and
  // the mark itself. Marks with no conversation at all are a pass of their own
  // (runMarksDistillPass), not a degenerate case of this one.
  if (fresh === 0) {
    return { ran: false, skipped: behind >= input.messages.length ? "no-new-messages" : "reader-silent" };
  }
  if (fresh < (input.minNewMessages ?? 1)) return { ran: false, skipped: "no-new-messages" };

  const { marks, capped, cursor: markCursorNext } = selectSilentMarks(
    input.annotations ?? [],
    input.bookId === undefined ? null : markCursor(meta, input.bookId),
  );
  // The whole transcript still goes to the model — a conversation about one
  // passage is one unit — so the dates come from all of it, while the coverage
  // is the part that is still owed.
  const coverage = distillCoverage(
    owed.map((m) => m.ts).sort((a, b) => a - b),
    behind,
  );
  const result = await runDistillation(
    {
      topicName: input.topicName,
      bookId: input.bookId,
      bookName: input.bookName,
      threadId: input.threadId,
      annotationId: input.annotationId,
      page: input.page,
      markedText: input.markedText,
      messages: input.messages,
      indexText: await deps.store.readIndexText(),
      ...(input.statements ? { statements: input.statements } : {}),
      dates: evidenceDates(input.messages.map((m) => m.ts)),
      silentMarks: marks,
      silentMarksCapped: capped,
    },
    deps.adapter,
    {
      run: deps.run,
      model: deps.model,
      signal: deps.signal,
      otherTopics: deps.otherTopics,
      statementEdges: deps.statementEdges,
    },
  );
  if (!result.ok) return { ran: true, coverage, ...result };
  // One cursor per thread this transcript came from, and — when this pass
  // actually saw the marks — the book's mark cursor. Spread first: the retell
  // pass keeps its own per-thread cursor in the same file (retell.ts) and a
  // hangup here must not wipe it.
  await deps.store.setMeta({
    ...meta,
    lastDistilledAt: now(),
    distilledMessages: {
      ...(meta.distilledMessages ?? {}),
      ...Object.fromEntries(parts.map((p) => [p.threadId, p.messages.length])),
    },
    distilledMessageKeys: {
      ...(meta.distilledMessageKeys ?? {}),
      ...Object.fromEntries(parts.map((p) => [p.threadId, cursorOver(p.messages).read])),
    },
    ...(markCursorNext !== null && input.bookId !== undefined
      ? { distilledMarks: { ...(meta.distilledMarks ?? {}), [input.bookId]: markCursorNext } }
      : {}),
  });
  return { ran: true, coverage, ...result };
}

// --- marks with no conversation ---

// The pass for a book the reader has only marked up: 34 highlights, not one
// question asked. Its own prompt rather than a branch of the transcript one,
// because the transcript prompt's whole footing — "a conversation just ended,
// distill what the reader said" — is false here, and a prompt that says
// something false about its own input gets answered as if it were true.
export const MARKS_DISTILL_AGENT_NAME = "marks_distiller";

export interface MarksDistillInput {
  topicName: string;
  // The book the marks are on, stamped onto whatever this pass writes.
  bookId?: string;
  bookName: string;
  // The marks since the book's cursor, newest first, already capped (the oldest
  // `cap` of them when there are more than that — see selectSilentMarks).
  marks: DistillAnnotation[];
  capped: boolean;
  indexText: string;
  // What is already held about this reader, read by the caller — the same
  // three-way judgement the transcript pass makes.
  statements?: readonly DistillStatement[];
  // When the marks below were made, from their own createdAt.
  dates: EvidenceDates | null;
}

export function buildMarksDistillSystemPrompt(input: MarksDistillInput): string {
  return [
    "You keep a reading companion's observations of its reader. This pass has no",
    "conversation to read. The reader has been marking up a book on their own —",
    "highlighting passages, now and then writing a note beside one — and has not",
    "asked you about any of it. The marks listed in the message below are the",
    "whole of what you have. Distill from them what is worth observing about the",
    "reader, using the observation tools.",
    "This is a silent background pass: the reader sees nothing. Make your tool",
    'calls, then finish with the single word "done".',
    "",
    "Read the marks as a distribution, not as a list of quotes:",
    "- How far they have got. The pages the marks span, and the furthest one,",
    "  are where the reader is in this book (reading-position).",
    "- What their attention settles on. Several marks that share a theme, or a",
    "  handful of pages marked far more densely than the rest, say what this",
    "  reader is actually reading the book for.",
    "- Whether they keep coming back to something. The same idea marked at pages",
    "  far apart is a stronger signal than any single mark, and is worth saying",
    "  so in the body.",
    "- What a note adds. A note phrased as a question, or as disagreement, is the",
    "  one place in a silent stretch where the reader speaks (stuck-point, belief,",
    "  correction).",
    "",
    "What marks cannot tell you: whether the reader understood any of it. A",
    "highlight is attention, not comprehension. Do not record understood-concept",
    "from marks alone, and say in the body that the observation comes from marks",
    "with no conversation behind them, so a later pass knows how much weight it",
    "carries.",
    "",
    "Observation types (one fact per observation):",
    "- reading-position: where the reader is in a material",
    "- stuck-point: something the reader is stuck on or confused by",
    "- understood-concept: something the reader has worked out",
    "- belief: an opinion, question, or hypothesis the reader voiced",
    "- correction: the reader corrected you or the material",
    "",
    "Curation rules:",
    "- Aggregate. A stretch of marks is worth one or two observations, never one",
    "  per mark: the marks are on disk already, with their own text, and an",
    "  observation that restates one adds nothing.",
    "- A reading-position for this book almost certainly exists in the index",
    "  already. The reader having got further is that observation happening again,",
    '  so add this stretch to it with "same-as" rather than writing a second one.',
    ...datingRule("stretch of marks", input.dates),
    "- Do not copy the marked passages into an observation. They are already",
    "  stored; what is not stored is what marking them says about the reader.",
    "- Anchor evidence: every observation you create must cite the annotation ids",
    "  it came from.",
    "- A short or scattered stretch of marks may yield nothing worth keeping;",
    "  making no tool call at all is a fine outcome.",
    "- Batch independent observation_update calls together in a single turn instead",
    "  of issuing them one per round.",
    ...relationSection(input),
  ].join("\n");
}

export function buildMarksDistillUserMessage(input: MarksDistillInput): string {
  const lines = [
    `Topic: ${input.topicName}`,
    `Book: ${input.bookName}`,
    ...(input.dates ? [`Marks made: ${formatEvidenceSpan(input.dates)}`] : []),
    "",
    `${input.marks.length} mark(s) since the last pass, newest first. None of them`,
    "was discussed with you — there is no transcript for this stretch of reading.",
  ];
  if (input.capped) {
    lines.push(
      `(the ${input.marks.length} oldest of a longer backlog; the rest follow in a later pass)`,
    );
  }
  return [...lines, ...markLines(input.marks)].join("\n");
}

export function buildMarksDistillAgent(
  input: MarksDistillInput,
  tools: AgentTool[],
  model?: SubagentModel,
): SubagentDefinition {
  return {
    name: MARKS_DISTILL_AGENT_NAME,
    description: "Curate this topic's observations from a stretch of silent reading.",
    label: "Distilling observations",
    systemPrompt: buildMarksDistillSystemPrompt(input),
    tools,
    maxRounds: DISTILL_MAX_ROUNDS,
    model,
    // Same reason as the transcript pass: a correct pass over a thin stretch of
    // marks makes no tool call at all, and "required" would file every one of
    // those as a failure and hold the cursor back.
    evidence: "optional",
    codemode: false,
    editData: false,
    briefTokenCap: DISTILL_BRIEF_TOKENS,
  };
}

export async function runMarksDistillation(
  input: MarksDistillInput,
  adapter: ObservationAdapter,
  deps: DistillDeps,
): Promise<DistillResult> {
  // No transcript, so no message indices are mounted at all; the anchor this
  // pass must cite is an annotation id, which it has in full in its prompt.
  return runObservationPass(
    {
      bookId: input.bookId,
      indexText: input.indexText,
      statements: input.statements,
      annotationDates: markDates(input.marks),
      verify: anchorVerifier(
        input.marks.map((m) => m.id),
        [],
      ),
      agent: (tools) => buildMarksDistillAgent(input, tools, deps.model),
      task: buildMarksDistillUserMessage(input),
    },
    adapter,
    deps,
  );
}

export interface MarksPassInput {
  topicName: string;
  bookId: string;
  bookName: string;
  // The book's marks, filtered here against the book's cursor.
  annotations: DistillAnnotation[];
  // How many new marks make a pass worth its cost. The sweep gates on this too,
  // before it picks a job; the pass re-checks against the cursor it just read.
  minNewMarks?: number;
  statements?: readonly DistillStatement[];
}

export type MarksPassResult =
  | { ran: false; skipped: "no-new-marks" }
  | ({ ran: true; coverage: DistillCoverage } & DistillResult);

// One pass over a book's silent marks, with the same cursor discipline as the
// transcript pass: the book's mark cursor moves only if the pass finished.
export async function runMarksDistillPass(
  input: MarksPassInput,
  deps: DistillPassDeps,
): Promise<MarksPassResult> {
  const now = deps.now ?? Date.now;
  const meta = await deps.store.getMeta();
  const { marks, capped, cursor } = selectSilentMarks(
    input.annotations,
    markCursor(meta, input.bookId),
  );
  if (marks.length < (input.minNewMarks ?? 1)) return { ran: false, skipped: "no-new-marks" };

  const stamps = marks.map((m) => m.createdAt);
  const coverage = distillCoverage(stamps, 0);
  const result = await runMarksDistillation(
    {
      topicName: input.topicName,
      bookId: input.bookId,
      bookName: input.bookName,
      marks,
      capped,
      indexText: await deps.store.readIndexText(),
      ...(input.statements ? { statements: input.statements } : {}),
      dates: evidenceDates(stamps),
    },
    deps.adapter,
    {
      run: deps.run,
      model: deps.model,
      signal: deps.signal,
      otherTopics: deps.otherTopics,
      statementEdges: deps.statementEdges,
    },
  );
  if (!result.ok) return { ran: true, coverage, ...result };
  await deps.store.setMeta({
    ...meta,
    lastDistilledAt: now(),
    ...(cursor !== null
      ? { distilledMarks: { ...(meta.distilledMarks ?? {}), [input.bookId]: cursor } }
      : {}),
  });
  return { ran: true, coverage, ...result };
}
