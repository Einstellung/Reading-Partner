// One conversation's turns on the durable runtime, for a chat surface that is
// not a book (docs/soul/87, 第二阶段; docs/72): the door now, info, meals, the
// coach and the retell as they move over. The book's two surfaces do the same
// in React (session/use-call.ts, phone/lesson/use-lesson-call.ts); this is
// that logic without React, so it can be tested and shared.
//
// A turn starts from the reader's line already in the conversation file and
// draws its rows after that line as the runtime projects them. What the reader
// says while it runs goes into it as a steer; what no run took is filed when
// it ends and, after an answer or a stop, opens the next turn. A stop keeps the
// half sentence and the receipts (the runtime lands them). A stall cuts the
// turn, which lands nothing, and it is asked again once — also once the
// conversation is closed: out of sight, with the request the turn was started
// with, and a second stall then leaves the place's box card instead of a row
// (docs/pitfall/709). A turn in flight when
// the conversation is opened — after a restart, the one recovery resumed — is
// followed the same way. Closing the conversation does not stop its turn
// (detach): it runs on out of sight and lands, and nothing more is drawn; the
// conversation opened again follows it — one still being assembled is waited
// for (detached-turns.ts holdStarting) — and the closed one lets go of it then
// (no stall watch, nothing filed). Every surface closes this way; only Stop
// stops. `leave` (stop, and draw nothing more) is left for tests to tear down.
//
// A bell rung for the conversation while it is open runs here too
// (place-bell.ts): its turn streams in the open conversation, can be stopped
// and talked into, and what the reader said into it opens the next turn as
// after any answer. Only a stall ends a bell's turn differently: it is not
// asked again here, the bell stays queued.
//
// A voice call's turn on the conversation ran here the same way while the chat
// was open (voice(); the call no longer has a caller for it, since it runs on
// the cascade front, docs/companion/136).

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { failedReplyText } from "../../ai/provider-failure";
import { applyRowChange } from "../../ai/turn-view/turn-rows";
import { catalogDescribe, landUnseenFailure, type DeviceDurable } from "../../legion/durable/device";
import { STALL_MESSAGE } from "../../legion/durable/stall";
import type { AiSurface } from "../../platform/app/cache-telemetry";
import {
  afterStall,
  drivePlaceTurn,
  resumedPlaceRows,
  type BeginTurn,
  type BookTurnEnd,
  type DrivenBookTurn,
} from "./book-turn-rows";
import { mergeTurnRows, type CallRow } from "./call-state";
import { holdDetached, holdStarting, releaseDetached } from "./detached-turns";
import type { PlaceTurnRequest, StallOptions } from "./durable-turn";

/** A turn assembled over the conversation as it stands. */
export type PlaceAssembled =
  | {
      kind: "turn";
      request: Omit<PlaceTurnRequest, "onView" | "describe" | "watches" | "stallMs">;
      /** What the turn had to leave out, shown under the answer and never filed. */
      notice?: string;
    }
  /** Not sent: the sentence stands in a failure row (no model set up, …). */
  | { kind: "failed"; message: string }
  /** Too big to leave the model room to answer. */
  | { kind: "refused"; message: string }
  /** Stopped while it was being assembled. */
  | { kind: "aborted" };

export interface PlaceSessionDeps {
  /** The device runtime, once started. */
  durable(): Promise<DeviceDurable> | undefined;
  /** The conversation's key in `rp.conversations`, to find a turn in flight. */
  key: string;
  surface: AiSurface;
  /** Assemble a turn; the reader's line is already in the conversation file. */
  assemble(signal: AbortSignal): Promise<PlaceAssembled>;
  /** The newest reader line's timestamp in the conversation file: the turn's rows come after it. */
  lastLine(): number;
  /** Replace the rows after `after` with these. */
  draw(after: number, rows: CallRow[]): void;
  /** Lines the reader said that no run took, into the conversation file at their own timestamps. */
  file(lines: readonly { text: string; ts: number }[]): void;
  streaming(on: boolean): void;
  stall?: StallOptions;
  now?: () => number;
}

export interface PlaceSession {
  /** A turn on the conversation as it stands. */
  ask(): void;
  /** The reader said `text` at `ts`: into the running turn. False when none is running. */
  say(text: string, ts: number): boolean;
  stop(): void;
  /** The turn is stopped and nothing more is drawn. No surface closes this way (detach); tests tear down with it. */
  leave(): void;
  /**
   * The surface is going away and the turn is not stopped: it runs on out of
   * sight, lands, and nothing more is drawn. What the reader said that no run
   * took is filed when it ends; no next turn is opened for it.
   */
  detach(): void;
  /** Follow the turn in flight on the conversation, if there is one. */
  resume(): Promise<boolean>;
  running(): boolean;
  /**
   * Run a bell's turn here, its rows after `after`. Null when a turn is
   * running; rejects when the turn could not start (the runtime is busy).
   */
  bell(after: number, request: PlaceBellRequest): Promise<BookTurnEnd> | null;
  /**
   * Run a voice call's turn here (meals/conversation/call.ts), ending as a
   * bell's does; every view's rows go to `onRows` as well, for the call to
   * speak. Null when a turn is running; `ended` rejects when the turn could
   * not start.
   */
  voice(after: number, request: PlaceBellRequest, onRows: (rows: CallRow[]) => void): GuestTurn | null;
  /** Resolves once no turn is running here. */
  idle(): Promise<void>;
}

/** A bell's turn, assembled; the line is the bell and carries no timestamp. */
export type PlaceBellRequest = Omit<PlaceTurnRequest, "onView" | "watches" | "stallMs">;

/** A turn another party asked for, running in the open conversation. */
export interface GuestTurn {
  ended: Promise<BookTurnEnd>;
  /** Stop it; nothing when the session has moved on to another turn. */
  stop(): void;
}

const openSessions = new Map<string, PlaceSession>();

/** A surface has the conversation `key` open in `session`. The returned function says it closed. */
export function registerOpenSession(key: string, session: PlaceSession): () => void {
  openSessions.set(key, session);
  return () => {
    if (openSessions.get(key) === session) openSessions.delete(key);
  };
}

/** The session a surface has open on the conversation `key`, if any. */
export function openPlaceSession(key: string): PlaceSession | undefined {
  return openSessions.get(key);
}

interface Live {
  after: number;
  /** A voice call's line: in the conversation file but not on this screen, so drawn above the turn. */
  line?: CallRow;
  placeholder: CallRow;
  controller: AbortController;
  rows: CallRow[];
  unsent: { text: string; ts: number }[];
  /** Steers on their way into the run: a stop waits for them, or it would read the inbox before they are in it (docs/pitfall/528). */
  steering: Promise<void>[];
  driven?: DrivenBookTurn;
  /** 0, or 1 once it was asked again after a stall. */
  attempt: number;
  /** Starts the turn's request again, for a stall with nobody looking; absent for a turn this process did not assemble. */
  again?: BeginTurn;
  settled: boolean;
  gone: boolean;
  /** Detached, and another session joined the turn: it watches and files for it. */
  released: boolean;
  /** Being started here: says when the runtime holds it, for a view opened meanwhile (detached-turns.ts holdStarting). */
  begun?: () => void;
  /** A bell's turn: who waits on its ending. */
  bell?: { resolve(end: BookTurnEnd): void; reject(e: unknown): void };
}

/** The rows after `after` replaced with a turn's, the rows `keep` names (cards raised during the turn) kept above them. */
export function withPlaceTurnRows<M extends CallRow>(
  messages: readonly M[],
  after: number,
  rows: readonly M[],
  keep: (m: M) => boolean = () => false,
): M[] {
  // A row the turn draws is drawn there, not also above it: a voice call's line under a turn that landed after it.
  const drawn = (m: M) => m.ts <= after && rows.some((r) => r.role === m.role && r.ts === m.ts);
  const before = messages.filter((m) => m.ts <= after && !drawn(m));
  const turn = messages.filter((m) => m.ts > after);
  const kept = turn.filter((m) => keep(m) && !rows.some((r) => r.role === m.role && r.ts === m.ts));
  return [...before, ...kept, ...mergeTurnRows(turn, rows)];
}

/** A turn that ended without a reply leaves a row of its own under what it wrote. */
function failureRow(kind: "refusal" | "error", message: string, ts: number): CallRow {
  return applyRowChange<CallRow>(
    { role: "ai", text: "", ts },
    kind === "refusal" ? { kind: "refusal", text: message } : { kind: "error", text: failedReplyText(message) },
  );
}

export function createPlaceSession(deps: PlaceSessionDeps): PlaceSession {
  const now = deps.now ?? Date.now;
  let live: Live | null = null;
  // The surface has closed (detach): a turn opened from here on, asked again after a stall, is drawn nowhere.
  let away = false;
  const waiters = new Set<() => void>();
  const notifyIdle = () => {
    if (live) return;
    for (const wake of waiters) wake();
    waiters.clear();
  };

  const queued = (lines: Live["unsent"]): CallRow[] => lines.map((u) => ({ role: "user", text: u.text, ts: u.ts, queued: true }));
  const plain = (lines: Live["unsent"]): CallRow[] => lines.map((u) => ({ role: "user", text: u.text, ts: u.ts }));
  const draw = (turn: Live, rows: CallRow[]) => {
    if (turn.gone) return;
    const line = turn.line;
    deps.draw(turn.after, line ? [line, ...rows.filter((r) => !(r.role === "user" && r.ts === line.ts))] : rows);
  };
  const drawLive = (turn: Live) => {
    const rows = turn.rows.length > 0 ? turn.rows : [turn.placeholder];
    const unsent = turn.unsent.filter((u) => !rows.some((r) => r.role === "user" && r.ts === u.ts));
    draw(turn, [...rows, ...queued(unsent)]);
  };

  const steerIn = (turn: Live, line: { text: string; ts: number }) => {
    const going = turn.driven
      ?.steer(line.text, line.ts)
      .then((taken) => {
        if (taken) turn.unsent = turn.unsent.filter((u) => u.ts !== line.ts);
      })
      // A steer that would not go is not taken: it stays to be filed.
      .catch(() => {});
    if (going) turn.steering.push(going);
  };

  // The runtime's stop withdraws the steers already in the run's inbox; one
  // still being submitted would be taken after the run ended and lost.
  const stopDriven = (turn: Live) => {
    const driven = turn.driven;
    if (!driven) return;
    void Promise.all(turn.steering).then(() => driven.stop());
  };

  const finish = (turn: Live, attempt: number, notice: string | undefined, end: BookTurnEnd) => {
    turn.bell?.resolve(end);
    settle(turn, attempt, notice, end);
    notifyIdle();
  };

  const settle = (turn: Live, attempt: number, notice: string | undefined, end: BookTurnEnd) => {
    if (turn.settled) return;
    turn.settled = true;
    if (turn.released) {
      if (live === turn) live = null;
      return;
    }
    const withdrawn = end.kind === "stopped" || end.kind === "stalled" ? end.steers : [];
    const steers = withdrawn.map((steer) => ({ text: steer.text, ts: steer.ts ?? now() }));
    // Everything the reader said that no run took, in the order it was said.
    const owed = [...steers, ...turn.unsent.filter((u) => !steers.some((steer) => steer.ts === u.ts))].sort(
      (a, b) => a.ts - b.ts,
    );
    if (owed.length > 0) deps.file(owed);
    if (live === turn) live = null;
    if (turn.gone) {
      // Nothing landed and nobody is looking: asked again all the same (docs/pitfall/709).
      if (end.kind === "stalled" && !turn.bell) unseenStall(turn, attempt);
      return;
    }
    deps.streaming(false);
    const lines = plain(owed);

    if (end.kind === "stalled" && turn.bell) {
      draw(turn, lines);
      return;
    }
    if (end.kind === "stalled") {
      // Nothing landed; the half-written rows go and the question is asked
      // again once (docs/pitfall/390). A second stall is a failure.
      const next = afterStall(attempt);
      if (next.askAgain) {
        draw(turn, lines);
        start(attempt + 1);
      } else {
        draw(turn, [...lines, failureRow("error", next.message, turn.placeholder.ts)]);
      }
      return;
    }
    const rows = [...end.rows];
    const tail = lines.filter((line) => !rows.some((r) => r.role === "user" && r.ts === line.ts));
    if (end.kind === "answered") {
      const last = rows.map((r) => r.role).lastIndexOf("ai");
      if (notice && last >= 0) rows[last] = { ...rows[last]!, notice };
      draw(turn, [...rows, ...tail]);
      // The model finished before a run took what the reader said: it opens the next turn.
      if (owed.length > 0) start(0);
      return;
    }
    // What a stopped or failed turn produced stays; a row that produced nothing is not a row.
    const kept = rows.filter((r) => r.role === "user" || r.text !== "" || (r.tools?.length ?? 0) > 0);
    if (end.kind === "stopped") {
      draw(turn, [...kept, ...tail]);
      // Stopping cuts off the answer, not the reader (docs/72).
      if (owed.length > 0) start(0);
      return;
    }
    // A bell's turn that failed leaves no row: the bell stays queued.
    if (turn.bell) {
      draw(turn, [...kept, ...tail]);
      return;
    }
    const at = Math.max(turn.placeholder.ts, ...kept.map((r) => r.ts + 1));
    // Retry and asking again are for the turn that failed: nothing is started on what was said into it.
    draw(turn, [...kept, failureRow(end.kind === "refused" ? "refusal" : "error", end.message, at), ...tail]);
  };

  // A stall on a closed conversation: the same request again, out of sight,
  // landing with the box card a reply nobody saw gets. A second stall, or a
  // turn there is no request for, puts that card with the failure instead.
  const unseenStall = (turn: Live, attempt: number) => {
    const next = afterStall(attempt);
    if (next.askAgain && turn.again) {
      const again = open(turn.after);
      again.again = turn.again;
      again.begun = holdStarting(deps.key);
      follow(again, attempt + 1, undefined, turn.again);
      return;
    }
    const failure = { ts: turn.placeholder.ts, message: STALL_MESSAGE };
    void deps
      .durable()
      ?.then((durable) => landUnseenFailure(durable, deps.key, failure, BACKGROUND_CONTEXT))
      .catch((e: unknown) => console.warn("a turn gave up unseen but its box item would not write", e));
  };

  const open = (after: number, line?: CallRow): Live => {
    const turn: Live = {
      after,
      ...(line ? { line } : {}),
      placeholder: { role: "ai", text: "", ts: Math.max(now(), after + 1), streaming: true },
      controller: new AbortController(),
      rows: [],
      unsent: [],
      steering: [],
      attempt: 0,
      settled: false,
      gone: away,
      released: false,
    };
    live = turn;
    if (!away) deps.streaming(true);
    drawLive(turn);
    return turn;
  };

  const follow = (
    turn: Live,
    attempt: number,
    notice: string | undefined,
    begin: (onRows: (rows: CallRow[]) => void) => Promise<DrivenBookTurn>,
  ) => {
    turn.attempt = attempt;
    const onRows = (rows: CallRow[]) => {
      if (live !== turn) return;
      turn.rows = rows;
      drawLive(turn);
    };
    begin(onRows)
      .then(async (driven) => {
        turn.driven = driven;
        turn.begun?.();
        if (turn.released) driven.unwatch();
        // Stopped, or the surface left, while the turn was starting.
        if (live !== turn) driven.stop();
        // Lines said while the turn was being assembled go in now.
        else for (const line of turn.unsent) steerIn(turn, line);
        finish(turn, attempt, notice, await driven.ended);
      })
      .catch((e: unknown) => {
        turn.begun?.();
        turn.bell?.reject(e);
        finish(turn, attempt, notice, { kind: "failed", rows: turn.rows, message: e instanceof Error ? e.message : String(e) });
      });
  };

  const start = (attempt: number) => {
    if (live) return;
    const turn = open(deps.lastLine());
    turn.begun = holdStarting(deps.key);
    void (async () => {
      let followed = false;
      try {
        followed = await assembleAndFollow(turn, attempt);
      } finally {
        if (!followed) turn.begun?.();
      }
    })();
  };

  /** True when the turn was handed to the runtime (follow), which then says when it has begun. */
  const assembleAndFollow = async (turn: Live, attempt: number): Promise<boolean> => {
    let assembled: PlaceAssembled;
    try {
      assembled = await deps.assemble(turn.controller.signal);
    } catch (e) {
      assembled = { kind: "failed", message: e instanceof Error ? e.message : String(e) };
    }
    // A stop while assembling has already put things right.
    if (turn.settled || turn.controller.signal.aborted) return false;
    if (assembled.kind === "aborted") return false;
    if (assembled.kind !== "turn") {
      finish(turn, attempt, undefined, { kind: assembled.kind, rows: [], message: assembled.message });
      return false;
    }
    const durable = deps.durable();
    if (!durable) {
      finish(turn, attempt, undefined, { kind: "failed", rows: [], message: "the turn runtime has not started" });
      return false;
    }
    const runtime = await durable;
    const request = { ...assembled.request, describe: catalogDescribe(assembled.request.tools), ...deps.stall };
    turn.again = (onRows) => drivePlaceTurn(runtime, request, onRows);
    follow(turn, attempt, assembled.notice, turn.again);
    return true;
  };

  // A bell's or a voice call's turn: it ends for whoever asked, is not asked
  // again on a stall and leaves no failure row.
  const guest = (after: number, request: PlaceBellRequest, voice?: (rows: CallRow[]) => void): GuestTurn | null => {
    if (live) return null;
    const { text, ts } = request.line;
    const turn = open(after, voice && ts !== undefined ? { role: "user", text, ts } : undefined);
    const ended = new Promise<BookTurnEnd>((resolve, reject) => (turn.bell = { resolve, reject }));
    turn.begun = holdStarting(deps.key);
    const durable = deps.durable();
    follow(turn, 0, undefined, async (onRows) => {
      if (!durable) throw new Error("the turn runtime has not started");
      return drivePlaceTurn(await durable, { ...request, ...deps.stall }, (rows) => {
        onRows(rows);
        voice?.(rows);
      });
    });
    return {
      ended,
      stop: () => {
        if (live === turn) session.stop();
      },
    };
  };

  const session: PlaceSession = {
    ask: () => start(0),
    say(text, ts) {
      const turn = live;
      if (!turn) return false;
      const line = { text, ts };
      turn.unsent.push(line);
      drawLive(turn);
      steerIn(turn, line);
      return true;
    },
    stop() {
      const turn = live;
      if (!turn) return;
      if (turn.driven) {
        // The ending comes from the runtime: the half sentence and receipts land, and are drawn then.
        stopDriven(turn);
        return;
      }
      // Still being assembled: nothing was sent.
      turn.settled = true;
      turn.controller.abort();
      turn.begun?.();
      live = null;
      deps.streaming(false);
      if (turn.unsent.length > 0) deps.file(turn.unsent);
      draw(turn, plain(turn.unsent));
      if (turn.unsent.length > 0) start(0);
      notifyIdle();
    },
    leave() {
      const turn = live;
      if (!turn) return;
      turn.gone = true;
      if (turn.driven) {
        stopDriven(turn);
        return;
      }
      turn.settled = true;
      turn.controller.abort();
      turn.begun?.();
      live = null;
      if (turn.unsent.length > 0) deps.file(turn.unsent);
      notifyIdle();
    },
    detach() {
      away = true;
      const turn = live;
      if (!turn) return;
      turn.gone = true;
      // Another session joining the turn takes over its stall watch and filing
      // (docs/pitfall/540), and how to ask it again: the turn running here then,
      // the one detached or the one asked again after it stalled.
      const settled = holdDetached(deps.key, () => {
        const now = live;
        if (!now) return;
        now.released = true;
        now.driven?.unwatch();
        return { attempt: now.attempt, ...(now.again ? { again: now.again } : {}) };
      });
      void session.idle().then(settled);
    },
    async resume() {
      if (live) return false;
      const durable = deps.durable();
      if (!durable) return false;
      const found = await resumedPlaceRows(await durable, deps.key, deps.surface, BACKGROUND_CONTEXT, deps.stall);
      if (!found || live) return false;
      const handed = releaseDetached(deps.key);
      const turn = open(found.after);
      if (handed?.again) turn.again = handed.again;
      follow(turn, handed?.attempt ?? 0, undefined, (onRows) => found.follow(onRows));
      return true;
    },
    running: () => live !== null,
    bell: (after, request) => guest(after, request)?.ended ?? null,
    voice: (after, request, onRows) => guest(after, request, onRows),
    idle() {
      if (!live) return Promise.resolve();
      return new Promise((resolve) => waiters.add(resolve));
    },
  };
  return session;
}
