// One book turn as rows on screen (docs/soul/87, 第一阶段; docs/72): drives
// durable-turn.ts's controller, turns every projected view into call rows, and
// says how the turn ended. Shared by the reading session (session/use-call.ts)
// and the phone lesson (ui/components/phone/lesson/use-lesson-call.ts).
//
// The rows come from the conversation's view state, so the reader's lines said
// into the turn, the rows they split, and the half sentence a stop keeps are
// all the runtime's; this only maps them and reports the ending.

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { isVisualReceipt, type Receipt, type ToolStatus } from "../../ai/turn-view/tool-status";
import { applyRowChange } from "../../ai/turn-view/turn-rows";
import type { TurnResult } from "../../legion/durable/extension";
import type { WithdrawnSteer } from "../../legion/durable/turn";
import { STALL_MESSAGE } from "../../legion/durable/stall";
import type { CallRow } from "./call-state";
import type { ReadingDurable } from "./durable-runtime";
import type { DeviceDurable } from "../../legion/durable/device";
import { aiDisabledReply } from "../../platform/ai-access/state";
import type { AiSurface } from "../../platform/app/cache-telemetry";
import type { BookOrigin } from "./durable-book";
import {
  resumedPlaceTurn,
  resumedTurn,
  runBookTurn,
  runPlaceTurn,
  type BookTurn,
  type BookTurnRequest,
  type PlaceTurnRequest,
  type StallOptions,
} from "./durable-turn";
import type { TurnView } from "./durable-view";
import { holdDetached, holdStarting } from "./detached-turns";
import { turnFailureView, type TurnFailure } from "./turn";

export type BookTurnEnd =
  | { kind: "answered"; rows: CallRow[] }
  /** Stop, or an abort from elsewhere; `steers` are the lines the model never took. */
  | { kind: "stopped"; rows: CallRow[]; steers: WithdrawnSteer[] }
  | { kind: "refused"; rows: CallRow[]; message: string }
  | { kind: "failed"; rows: CallRow[]; message: string }
  /** The stall watch cut it: nothing landed, and the turn is asked again once. */
  | { kind: "stalled"; steers: WithdrawnSteer[] };

export interface DrivenBookTurn {
  /** A line into the running turn; false when no run is going to take it. */
  steer(text: string, ts: number): Promise<boolean>;
  stop(): void;
  ended: Promise<BookTurnEnd>;
  /** Stop watching for a stall: another follower of the turn has taken it over. */
  unwatch(): void;
}

/** Starts a turn and follows it as rows: what a turn was asked with, kept to ask it again. */
export type BeginTurn = (onRows: (rows: CallRow[]) => void) => Promise<DrivenBookTurn>;

/** A stalled turn is asked again once (docs/pitfall/390); a second stall is shown as a failure. */
export function afterStall(attempt: number): { askAgain: true } | { askAgain: false; message: string } {
  return attempt === 0 ? { askAgain: true } : { askAgain: false, message: STALL_MESSAGE };
}

/**
 * A turn whose view has closed stalled (docs/pitfall/709): asked again once,
 * out of sight, with the request it was started with (`again`), so it lands
 * with the box card a reply nobody saw gets. A second stall, or a turn there
 * is no request for, ends in `failed`. A view that opens the conversation
 * meanwhile joins the turn and takes it over (detached-turns.ts).
 */
export function askAgainUnseen(
  key: string,
  attempt: number,
  again: BeginTurn | undefined,
  failed: (message: string) => void,
): void {
  if (!afterStall(attempt).askAgain || !again) {
    failed(STALL_MESSAGE);
    return;
  }
  const begun = holdStarting(key);
  let driven: DrivenBookTurn | undefined;
  let released = false;
  const settled = holdDetached(key, () => {
    released = true;
    driven?.unwatch();
    return { attempt: attempt + 1, again };
  });
  again(() => {})
    .then(async (turn) => {
      driven = turn;
      begun();
      if (released) turn.unwatch();
      const end = await turn.ended;
      settled();
      if (!released && end.kind === "stalled") askAgainUnseen(key, attempt + 1, again, failed);
    })
    .catch((e: unknown) => {
      begun();
      settled();
      console.warn("a turn asked again out of sight did not start", e);
    });
}

function toolStatus(tool: TurnView["rows"][number] & { role: "ai" }): ToolStatus[] {
  return tool.tools.map((t) => ({
    name: t.name,
    label: t.label,
    state: t.state === "error" ? "error" : t.state === "done" ? "done" : "running",
    ...(t.quiet ? { quiet: true as const } : {}),
    ...(t.receipt !== undefined ? { receipt: t.receipt as Receipt } : {}),
  }));
}

/** A projected view as call rows: the streaming row carries the phase, a queued line its mark. */
export function viewRows(view: TurnView): CallRow[] {
  return view.rows.map((row): CallRow => {
    if (row.role === "user") return { role: "user", text: row.text, ts: row.ts, ...(row.queued ? { queued: true } : {}) };
    const tools = toolStatus(row);
    return {
      role: "ai",
      text: row.text,
      ts: row.ts,
      ...(tools.length > 0 ? { tools } : {}),
      ...(row.streaming ? { streaming: true, ...(view.phase ? { phase: view.phase } : {}) } : {}),
    };
  });
}

/** How the turn ended, from what `rp.turn` settled with. */
export function turnEnd(
  result: TurnResult | undefined,
  rows: CallRow[],
  stopped: WithdrawnSteer[] | undefined,
): Exclude<BookTurnEnd, { kind: "stalled" }> {
  if (stopped || result?.status !== "done" || result.refusal !== undefined) {
    rows = rows.map((row) => row.tools?.some((tool) => isVisualReceipt(tool.receipt))
      ? { ...row, tools: row.tools.filter((tool) => !isVisualReceipt(tool.receipt)) }
      : row);
  }
  if (result?.refusal !== undefined) return { kind: "refused", rows, message: result.refusal };
  if (stopped) return { kind: "stopped", rows, steers: stopped };
  if (!result) return { kind: "failed", rows, message: "the turn did not finish" };
  if (result.status === "done") return { kind: "answered", rows };
  if (result.reason === "aborted") return { kind: "stopped", rows, steers: [] };
  const message = result.detail ?? result.reason ?? "the turn ended without an answer";
  return { kind: "failed", rows, message: aiDisabledReply(message) ?? message };
}

/** A turn that ended without a reply leaves a row of its own under what it wrote. */
export function turnFailureRow(kind: TurnFailure, message: string, ts: number): CallRow {
  const view = turnFailureView(kind, message);
  return applyRowChange<CallRow>(
    { role: "ai", text: "", ts },
    { kind: view.as === "notice" ? "refusal" : "error", text: view.text },
  );
}

/** Start a book turn and follow it as rows. `onRows` gets every view, mapped. */
export function driveBookTurn(
  durable: ReadingDurable,
  request: Omit<BookTurnRequest, "onView">,
  onRows: (rows: CallRow[]) => void,
  context: Context = BACKGROUND_CONTEXT,
): Promise<DrivenBookTurn> {
  return asRows((onView) => runBookTurn(durable, { ...request, onView }, context), onRows);
}

/** A turn in flight on a thread that nothing on screen holds, before it is followed. */
export interface ResumedBookTurn {
  /** Every row of the turn comes after this timestamp. */
  after: number;
  follow(onRows: (rows: CallRow[]) => void): Promise<DrivenBookTurn>;
}

/**
 * The turn in flight on a book thread the reader is opening — after a
 * restart, the one recovery resumed (docs/soul/87, "被杀之后") — so it can be
 * drawn, stopped, steered and cut on a stall like one started here, and a
 * stall ends it `stalled` for the caller to ask again. Undefined when idle.
 */
export async function resumedBookTurn(
  durable: ReadingDurable,
  origin: Pick<BookOrigin, "home" | "threadId">,
  context: Context = BACKGROUND_CONTEXT,
  stall: StallOptions = {},
): Promise<ResumedBookTurn | undefined> {
  const found = await resumedTurn(durable, origin, context, stall);
  if (!found) return undefined;
  return { after: found.startedAt, follow: (onRows) => asRows((onView) => found.follow(onView), onRows) };
}

/** Start a turn on any place's conversation and follow it as rows (durable-turn.ts runPlaceTurn). */
export function drivePlaceTurn(
  durable: DeviceDurable,
  request: Omit<PlaceTurnRequest, "onView">,
  onRows: (rows: CallRow[]) => void,
  context: Context = BACKGROUND_CONTEXT,
): Promise<DrivenBookTurn> {
  return asRows((onView) => runPlaceTurn(durable, { ...request, onView }, context), onRows);
}

/** The turn in flight on a place's conversation, before it is followed; undefined when idle. */
export async function resumedPlaceRows(
  durable: DeviceDurable,
  key: string,
  surface: AiSurface,
  context: Context = BACKGROUND_CONTEXT,
  stall: StallOptions = {},
): Promise<ResumedBookTurn | undefined> {
  const found = await resumedPlaceTurn(durable, key, () => surface, context, stall);
  if (!found) return undefined;
  return { after: found.startedAt, follow: (onRows) => asRows((onView) => found.follow(onView), onRows) };
}

async function asRows(
  begin: (onView: (view: TurnView) => void) => Promise<BookTurn>,
  onRows: (rows: CallRow[]) => void,
): Promise<DrivenBookTurn> {
  let rows: CallRow[] = [];
  let stopping: Promise<WithdrawnSteer[]> | undefined;
  const turn = await begin((view) => {
    rows = viewRows(view);
    onRows(rows);
  });
  const ended = turn.settled.then(async ({ result, stalled }): Promise<BookTurnEnd> => {
    if (stalled) return { kind: "stalled", steers: stalled };
    // The last view before the run ended is what landed: every row committed.
    const final = rows.map((row) => (row.streaming ? { ...row, streaming: undefined, phase: undefined } : row));
    return turnEnd(result, final, stopping ? await stopping : undefined);
  });
  return {
    steer: (text, ts) => turn.steer(text, ts),
    stop() {
      stopping ??= turn.stop();
    },
    ended,
    unwatch: () => turn.unwatch(),
  };
}
