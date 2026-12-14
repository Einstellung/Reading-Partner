// The cascade front (docs/companion/136 "两层"、"前台接口"): the call's turns
// answered by one short model call each, outside the durable runtime and never
// queued behind another turn on the conversation. It plugs into the existing
// driver (voice-call.ts) as its model and transcript ports, and takes the floor
// on its own through program turns: a result that came back, opened on screen
// and read out word for word, and the sentence that says a run failed.
//
// A reply can carry a sentence and a delegate together. The sentence is spoken
// as it streams, the call is carried out as soon as it arrives, nothing is fed
// back, and the turn ends. A reply that only hands off gets the filler line; one
// that only calls a run back or stops a read-out gets a short acknowledgement;
// one that fails before it said or did anything gets the lost cue when the
// reader can try again.

import { speechUncertain, type ConversationEvent, type UncertainSpan } from "../../../voice/conversation";
import { formatUncertainHint } from "../glossary-repair";
import type { SessionEffect, SessionPhase, VoiceTurn } from "../voice-session";
import { INTERRUPTED_MARK } from "../voice-session";
import { KICKOFF_TURN, type VoiceCallModel, type VoiceCallTranscript } from "../voice-call";
import type { CallNote } from "../../think/contract";
import type { AgentTool } from "../../../legion/durable/contract";
import { aiDisabledReply } from "../../../platform/ai-access/state";
import { errMsg } from "../../../platform/std/errors";
import type { CallBack } from "./backend";
import { estimateTokens, FRONT_TOKEN_CAP, frontMessages, frontRequest } from "./context";
import type { CallLine, FrontCall, FrontContext, FrontListRow, FrontNote, HeardUpTo, VoiceFront } from "./contract";
import { ackLine, fillerLine, type FillerPort } from "./filler";
import { frontMarks, monotonicNow, type MarkSink } from "./marks";
import type { FrontModel, FrontModelRequest } from "./model";
import { stallWatches, type StallWatch, type StallWatches } from "../../../legion/durable/stall";
import { buildFrontTools, type FrontActions } from "./tools";

/** The quiet before the front speaks up on its own (136 "回来"; a starting value). */
export const FRONT_GAP_MS = 2000;

/**
 * How long the front's request may go before the first text or tool call. A
 * request that never answers is cut here and fails the turn; the reading turn's
 * 90 s window is far too long for a call. Real first bytes on device: p90
 * about 4.8 s, the slowest about 10 s.
 */
export const FRONT_FIRST_BYTE_MS = 15_000;

/** How long the request may say nothing once it has started answering. */
export const FRONT_CHUNK_STALL_MS = 8_000;

/** How often the stall clock is read: the limits are seconds, not minutes. */
const FRONT_STALL_TICK_MS = 500;

/** What a turn whose request was cut for silence fails with. */
export class FrontStallError extends Error {
  constructor(readonly waitedFor: "first-byte" | "chunk") {
    super(waitedFor === "first-byte" ? "the front model never started answering" : "the front model stopped answering partway through");
    this.name = "FrontStallError";
  }
}

/** What the driver lets the front see and do. */
export interface FrontFloor {
  /** Start a program turn if the floor is free. Resolves to whether it took it. */
  program(turn: number): Promise<boolean>;
}

/** A line the front writes to the conversation the call belongs to. */
export type FrontWriter = (line: { key: string; role: "user" | "ai"; text: string; corrected?: true }) => void;

/** A result opened on screen while it is read out (136 "落盒"). */
export interface FrontCard {
  number: number;
  text: string;
}

export interface CascadeFrontDeps {
  model: FrontModel;
  backend: CallBack;
  /** Where the call is held, as the front is told it. Read at every turn. */
  place: () => string | Promise<string>;
  /**
   * What a screen laid on the call (live/call-host.ts), read at every turn:
   * lines for the place section under their own cap, and tools on top of the four.
   */
  attached?: () => string | null;
  extraTools?: () => readonly AgentTool[];
  /** The companion's name (companionNameOf), fixed for the call; the default when absent. */
  name?: string;
  /** The conversation file. Read-outs are not written: the result is in it already. */
  write: FrontWriter;
  preview?: FrontWriter;
  clear?: (key: string) => void;
  filler: FillerPort;
  /** The recogniser's locale, which the filler line is said in. */
  locale: string;
  marks: MarkSink;
  /**
   * A named moment as it happens: each turn mark as `front:<mark>`, and the
   * back half's traffic (`front:delegate-done`, `front:note`, `front:notify`,
   * `front:read-out-start`/`-end`, `front:cue`). The silent bench's trace.
   */
  trace?: (name: string, data?: Record<string, unknown>) => void;
  /** Open a result on screen; called again for one already open, which the screen keeps once. */
  onShow: (card: FrontCard) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => () => void;
  gapMs?: number;
  /** Where the request's stall watch runs: the app's shared registry unless a test hands its own. */
  stall?: StallWatches;
}

// A `say` is the program's own sentence (a prep timer running out, the next
// step asked for), spoken as it is through the read-out path: no model turn.
// A `read` that `arrived` is a result that came back, read without being
// asked; the others are the reader's read_out.
type Program =
  | { kind: "notify"; notes: FrontNote[] }
  | { kind: "read"; number: number; from: number; arrived?: boolean }
  | { kind: "say"; text: string };

export interface CascadeFront extends VoiceFront {
  model: VoiceCallModel;
  transcript: VoiceCallTranscript;
  bind(floor: FrontFloor): void;
  /** Every effect the driver performs, before it performs it. */
  observe(effect: SessionEffect): void;
  /** Every event the native call sends. */
  event(event: ConversationEvent): void;
  /** The numbered list as the front sees it now. */
  list(): FrontListRow[];
  /** Speak the program's sentence word for word when the floor is next free: nobody talking, no 2 s gap. */
  say(text: string): void;
}

const BOUNDARY = /[。！？；.!?\n]/;

/** Where to pick a read-out up again: the start of the sentence it was cut in. */
export function resumeOffset(heard: string): number {
  const said = heard.endsWith(INTERRUPTED_MARK) ? heard.slice(0, -INTERRUPTED_MARK.length).trimEnd() : heard;
  for (let i = said.length - 2; i >= 0; i--) if (BOUNDARY.test(said[i]!)) return i + 1;
  return 0;
}

export function createCascadeFront(deps: CascadeFrontDeps): CascadeFront {
  const now = deps.now ?? monotonicNow;
  const setTimer =
    deps.setTimer ??
    ((fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const gap = deps.gapMs ?? FRONT_GAP_MS;
  const trace = deps.trace ?? (() => {});
  const marks = frontMarks(deps.marks, now, (turn, name) => trace(`front:${name}`, { turn }));
  const watches = deps.stall ?? stallWatches();

  let floor: FrontFloor | null = null;
  let phase: SessionPhase = "idle";
  let userSpeaking = false;
  let held = false;
  let quietSince = now();
  let nextProgram = -1;
  let timer: (() => void) | null = null;
  let unsubscribe: (() => void) | null = null;

  let lines: CallLine[] = [];
  let lineAt = new Map<string, number>();
  let uncertainByTurn = new Map<number, UncertainSpan[]>();
  const programs = new Map<number, Program>();
  // Failed runs, and results with no text, for the front to say a sentence about.
  let notes: FrontNote[] = [];
  // Results that came back, by number, waiting for a gap to be shown and read.
  let arrivals: number[] = [];
  let reads: Program[] = [];
  // Where an interrupted read-out picks up again, by number.
  const resumeAt = new Map<number, number>();
  // The result whose read-out the reader last cut off and that was not read since.
  let cutOff: number | null = null;

  function list(): FrontListRow[] {
    return deps.backend
      .tasks()
      .slice(-10)
      .map((t) => ({
        number: t.n,
        task: t.task,
        status: t.state,
        ...(t.progress ? { progress: t.progress } : {}),
        ...(t.cover ? { cover: t.cover } : t.reason ? { cover: t.reason } : {}),
      }));
  }

  // A place read off a promise is waited for; a fixed one is not, so the
  // request goes out in the same tick the turn is asked in. Either way the list
  // and the lines are the ones standing when the turn was asked.
  function context(): FrontContext | Promise<FrontContext> {
    const place = deps.place();
    const attached = deps.attached?.();
    const named = { ...(deps.name === undefined ? {} : { name: deps.name }), ...(attached ? { attached } : {}) };
    if (typeof place === "string") return { ...named, place, list: list(), lines };
    const now = { ...named, list: list(), lines: [...lines] };
    return place.then((p) => ({ place: p, ...now }));
  }

  // The floor is free for a read-out the reader asked for at once, and for a
  // result that came back or a notice after the gap.
  function schedule(): void {
    timer?.();
    timer = null;
    if (!floor || (reads.length === 0 && arrivals.length === 0 && notes.length === 0)) return;
    if (phase !== "listening" || userSpeaking) return;
    if (reads.length > 0) {
      void take();
      return;
    }
    if (held) return;
    const wait = quietSince + gap - now();
    if (wait <= 0) void take();
    else timer = setTimer(schedule, wait);
  }

  // One program turn asked for at a time: the floor answers asynchronously.
  let taking = false;

  async function take(): Promise<void> {
    if (!floor || taking) return;
    const arrived = arrivals[0];
    const program: Program | undefined =
      reads.length > 0
        ? reads[0]
        : arrived !== undefined
          ? { kind: "read", number: arrived, from: 0, arrived: true }
          : notes.length > 0
            ? { kind: "notify", notes: [...notes] }
            : undefined;
    if (!program) return;
    const id = nextProgram--;
    programs.set(id, program);
    taking = true;
    const took = await floor.program(id).finally(() => {
      taking = false;
    });
    if (!took) {
      programs.delete(id);
      return;
    }
    if (program.kind === "read") {
      if (program.arrived) arrivals = arrivals.filter((n) => n !== program.number);
      else reads.shift();
      held = true;
    } else if (program.kind === "say") reads.shift();
    else notes = notes.filter((n) => !program.notes.includes(n));
  }

  // A notice whose request was cut before it was said goes back in line, ahead
  // of whatever came in since, for the next gap.
  function requeue(program: Extract<Program, { kind: "notify" }>): void {
    const numbers = new Set(program.notes.map((n) => n.number));
    notes = [...program.notes, ...notes.filter((n) => !numbers.has(n.number))];
    schedule();
  }

  const actions: FrontActions = {
    async cancel(n, said) {
      const r = await deps.backend.cancel(n);
      trace("front:cancel", { number: n, said: said.slice(0, 120), cancelled: r.ok, ...(r.ok ? {} : { reason: r.reason }) });
      return r.ok ? `#${n} called back.` : `#${n} not called back: ${r.reason ?? "unknown"}`;
    },
    async readOut(n) {
      const text = await deps.backend.text(n);
      if (!text) return `#${n} has nothing to read yet.`;
      reads.push({ kind: "read", number: n, from: resumeAt.get(n) ?? 0 });
      return `#${n} will be read out.`;
    },
    // On screen and not to be read again: told (136 "落盒").
    async stopReading(n) {
      const numbers = n === null ? [...(cutOff === null ? [] : [cutOff]), ...arrivals] : [n];
      const stopped = new Set(numbers);
      arrivals = arrivals.filter((a) => !stopped.has(a));
      reads = reads.filter((r) => r.kind !== "read" || !stopped.has(r.number));
      if (cutOff !== null && stopped.has(cutOff)) cutOff = null;
      const done: number[] = [];
      for (const number of stopped) {
        resumeAt.delete(number);
        const text = await deps.backend.text(number);
        if (!text) continue;
        deps.onShow({ number, text });
        await deps.backend.told(number);
        done.push(number);
      }
      trace("front:stop-reading", { numbers: done });
      return done.length > 0 ? `Stopped reading ${done.map((d) => `#${d}`).join(", ")}; on screen.` : "Nothing was being read.";
    },
  };
  const tools = buildFrontTools(deps.backend.delegateTool(), actions);

  // The model call under the stall limits: silent past FRONT_FIRST_BYTE_MS
  // before it says anything, or past FRONT_CHUNK_STALL_MS once it has, and the
  // request is aborted and the turn fails as a failed request does. Raced, so a
  // stream that ignores the abort cannot hold the turn open, and whatever it
  // sends afterwards is dropped.
  async function request(turn: number, req: FrontModelRequest): Promise<void> {
    const controller = new AbortController();
    const cut = (): void => controller.abort();
    if (req.signal.aborted) cut();
    else req.signal.addEventListener("abort", cut, { once: true });
    let fail: (e: FrontStallError) => void = () => {};
    const stalled = new Promise<never>((_, reject) => {
      fail = reject;
    });
    let dead = false;
    const arm = (waitedFor: FrontStallError["waitedFor"]): StallWatch =>
      watches.watch({
        stallMs: waitedFor === "first-byte" ? FRONT_FIRST_BYTE_MS : FRONT_CHUNK_STALL_MS,
        tickMs: FRONT_STALL_TICK_MS,
        onStall: () => {
          dead = true;
          trace("front:stall", { turn, waitedFor });
          controller.abort();
          fail(new FrontStallError(waitedFor));
        },
      });
    let watch = arm("first-byte");
    let answering = false;
    // Thinking and a tool call's streaming arguments are not the first byte;
    // once something has been said they count as the stream being alive.
    const said = (): void => {
      if (answering) return watch.beat();
      answering = true;
      watch.stop();
      watch = arm("chunk");
    };
    try {
      await Promise.race([
        deps.model({
          ...req,
          signal: controller.signal,
          onText: (chunk) => {
            if (dead) return;
            said();
            req.onText(chunk);
          },
          onToolCall: (call) => {
            if (dead) return;
            said();
            req.onToolCall(call);
          },
          onProgress: (output) => {
            if (dead) return;
            if (output) said();
            else if (answering) watch.beat();
          },
        }),
        stalled,
      ]);
    } finally {
      watch.stop();
      req.signal.removeEventListener("abort", cut);
    }
  }

  // What is read is on screen: this result, and with one that came back, every
  // other result waiting its turn, so two back at once are both open.
  async function readOut(program: Extract<Program, { kind: "read" }>, onDelta: (s: string) => void): Promise<void> {
    const numbers = [program.number, ...(program.arrived ? arrivals.filter((n) => n !== program.number) : [])];
    let text: string | null = null;
    for (const number of numbers) {
      const t = await deps.backend.text(number);
      if (number === program.number) text = t;
      if (t) deps.onShow({ number, text: t });
    }
    if (text) onDelta(text.slice(program.from));
  }

  async function notify(turn: number, program: Extract<Program, { kind: "notify" }>, req: Parameters<VoiceCallModel["ask"]>[0]): Promise<void> {
    const ctx = context();
    const { system, messages } = frontRequest(ctx instanceof Promise ? await ctx : ctx);
    const about = program.notes
      .map((n) => `#${n.number} (${n.task}) ${n.outcome === "done" ? "came back with nothing to read" : `failed: ${n.cover}`}`)
      .join("; ");
    messages.push({ role: "user", text: `(Not said by the reader. ${about}. Tell the reader in one sentence.)` });
    await request(turn, {
      system,
      messages,
      tools: [],
      signal: req.signal,
      onSent: () => marks.mark(turn, "request-sent"),
      onText: (chunk) => {
        marks.mark(turn, "first-byte");
        req.onDelta(chunk);
      },
      onToolCall: () => {},
    });
  }

  async function answer(req: Parameters<VoiceCallModel["ask"]>[0]): Promise<void> {
    const { turn } = req;
    const userLine = lineAt.get(`${turn}:user`);
    const atAsk = context();
    const ctx = atAsk instanceof Promise ? await atAsk : atAsk;
    const { system, messages } = frontRequest(ctx, req.readingFocus);
    // The greeting and an audio input with no ASR text have no recorded line.
    if (userLine === undefined || messages[messages.length - 1]?.role !== "user") messages.push({ role: "user", text: req.text });
    const audio = req.audio ? {
      parts: req.audio,
      // The current transcript may have been joined with an older reader
      // line by frontMessages. Remove only the current one before joining.
      history: frontMessages(ctx.lines.filter((_, index) => index !== userLine), FRONT_TOKEN_CAP - estimateTokens(system)),
      hasTranscript: Boolean(req.text) && !req.partialTranscript,
      ...(req.onTranscript ? { onTranscript: req.onTranscript } : {}),
    } : undefined;
    const hintSpans = uncertainByTurn.get(turn);
    const hint = hintSpans ? formatUncertainHint(hintSpans) : null;
    if (hint) {
      const last = messages[messages.length - 1];
      if (last?.role === "user") {
        messages[messages.length - 1] = { role: "user", text: `${last.text}\n${hint}` };
      }
    }
    let said = false;
    let handed = false;
    let calledBack = false;
    const calls: Promise<void>[] = [];
    // stop_reading only while there is a reading to stop: a cut-off one, or one waiting its turn.
    const reading = cutOff !== null || arrivals.length > 0 || reads.some((r) => r.kind === "read");
    const offered = [...tools.filter((t) => reading || t.name !== "stop_reading"), ...(deps.extraTools?.() ?? [])];
    const byName = new Map(offered.map((t) => [t.name, t]));
    const asked = request(turn, {
      system,
      messages,
      ...(audio ? { audio } : {}),
      tools: offered,
      signal: req.signal,
      onSent: () => marks.mark(turn, "request-sent"),
      onText: (chunk) => {
        marks.mark(turn, "first-byte");
        if (chunk.trim()) said = true;
        req.onDelta(chunk);
      },
      onToolCall: ({ name, args }) => {
        const tool = byName.get(name);
        if (!tool) return;
        if (name === "delegate") marks.mark(turn, "delegate-sent");
        if (name === "cancel" || name === "stop_reading") calledBack = true;
        req.onActivity({ kind: "tool", name, phase: "start" });
        // Carried out whatever happens to the sentence: a barge-in cuts what
        // the front is saying, not what it handed off (136 一期).
        calls.push(
          tool
            .execute(args)
            .then(
              (out) => {
                if (name === "delegate") {
                  handed = true;
                  trace("front:delegate-done", { turn, out: (typeof out === "string" ? out : out.text).slice(0, 80) });
                }
                console.info(`RP-FRONT tool ${name}: ${typeof out === "string" ? out : out.text}`);
              },
              (e) => console.warn(`RP-FRONT tool ${name} failed`, e),
            )
            .finally(() => req.onActivity({ kind: "tool", name, phase: "end" })),
        );
      },
    });
    try {
      await asked;
    } catch (e) {
      // Prompt the reader to ask again if the turn did nothing, the reader
      // is still waiting, and the failure is one that can change on a retry.
      if (said || calls.length > 0 || req.signal.aborted || turn === KICKOFF_TURN || aiDisabledReply(errMsg(e))) throw e;
      const played = await deps.filler.play("lost", deps.locale);
      trace("front:cue", { turn, kind: "lost", played });
      if (played) throw e;
      // Said as the reply instead, so the turn ends as one that answered.
      console.warn("RP-FRONT reply failed", e);
      req.onDelta(fillerLine("lost", deps.locale));
      return;
    }
    await Promise.all(calls);
    if (handed && !said && !req.signal.aborted) {
      const played = await deps.filler.play("thinking", deps.locale);
      trace("front:cue", { turn, kind: "thinking", played });
      if (!played) req.onDelta(fillerLine("thinking", deps.locale));
    } else if (calledBack && !said && !req.signal.aborted) req.onDelta(ackLine(deps.locale));
  }

  const model: VoiceCallModel = {
    async ask(req) {
      const program = programs.get(req.turn);
      if (program) {
        trace(program.kind === "read" ? "front:read-out-start" : program.kind === "say" ? "front:say" : "front:notify", {
          turn: req.turn,
          ...(program.kind === "read"
            ? { number: program.number }
            : program.kind === "say"
              ? { chars: program.text.length }
              : { numbers: program.notes.map((n) => n.number) }),
        });
      }
      try {
        if (program?.kind === "read") await readOut(program, req.onDelta);
        else if (program?.kind === "say") req.onDelta(program.text);
        else if (program?.kind === "notify") {
          await notify(req.turn, program, req).catch((e) => {
            if (!req.signal.aborted) throw e;
          });
          if (req.signal.aborted) {
            trace("front:notify-requeued", { turn: req.turn, numbers: program.notes.map((n) => n.number) });
            requeue(program);
          }
        } else await answer(req);
      } finally {
        marks.flush(req.turn, program ? (program.kind === "notify" ? "notify" : "read-out") : undefined);
      }
    },
  };

  function keep(entry: VoiceTurn): void {
    const key = `${entry.turn}:${entry.role}`;
    const program = programs.get(entry.turn);
    const line: CallLine = {
      role: entry.role,
      text: entry.text,
      ...(entry.interrupted ? { interrupted: true } : {}),
      ...(program?.kind === "read" ? { readOut: String(program.number) } : {}),
    };
    const at = lineAt.get(key);
    if (at === undefined) {
      lineAt.set(key, lines.length);
      lines.push(line);
    } else lines[at] = line;
    if (program?.kind === "read") {
      trace("front:read-out-end", { turn: entry.turn, number: program.number, interrupted: Boolean(entry.interrupted) });
      if (entry.interrupted) {
        resumeAt.set(program.number, program.from + resumeOffset(entry.text));
        cutOff = program.number;
      } else {
        resumeAt.delete(program.number);
        if (cutOff === program.number) cutOff = null;
        void deps.backend.told(program.number);
      }
      held = false;
      return;
    }
    deps.write({ key, role: entry.role, text: entry.text, ...(entry.corrected ? { corrected: true } : {}) });
  }

  const transcript: VoiceCallTranscript = {
    begin() {
      lines = [];
      lineAt = new Map();
      uncertainByTurn = new Map();
    },
    record: keep,
    ...(deps.preview ? {
      preview(turn: number, role: VoiceTurn["role"], text: string) {
        if (programs.get(turn)?.kind !== "read") deps.preview?.({ key: `${turn}:${role}`, role, text });
      },
      clear(turn: number, role: VoiceTurn["role"]) {
        deps.clear?.(`${turn}:${role}`);
      },
    } : {}),
  };

  function onNote(note: CallNote): void {
    trace("front:note", {
      number: note.n,
      status: note.status,
      ...(note.status === "failed" ? { reason: note.reason.slice(0, 200) } : {}),
    });
    front.notify({
      number: note.n,
      task: note.task,
      outcome: note.status,
      cover: note.status === "done" ? note.cover : note.reason,
    });
  }

  const front: CascadeFront = {
    id: "cascade",
    turnTaking: "local",
    speech: "tts",
    model,
    transcript,
    list,
    say(text) {
      if (!text.trim()) return;
      reads.push({ kind: "say", text });
      schedule();
    },
    async open(c: FrontCall) {
      void c;
      unsubscribe = deps.backend.subscribe(onNote);
    },
    bind(f) {
      floor = f;
    },
    // A result with text waits to be shown and read; a failure, or a result
    // with nothing to read, waits for the front's sentence.
    notify(note) {
      const queued = () => arrivals.includes(note.number) || notes.some((n) => n.number === note.number);
      if (queued()) return;
      if (note.outcome === "failed") {
        notes.push(note);
        schedule();
        return;
      }
      void deps.backend.text(note.number).then((text) => {
        if (queued()) return;
        if (text?.trim()) arrivals.push(note.number);
        else notes.push(note);
        schedule();
      });
    },
    // The cascade's barge-in is the driver's: the session cuts the sentence
    // being said and nothing else. Nothing for the front to do on top.
    interrupt(heard: HeardUpTo) {
      void heard;
    },
    hold(on) {
      held = on;
      if (!on) schedule();
    },
    observe(effect) {
      if (effect.type === "speak-push") marks.mark(effect.turn, "first-sentence-to-tts");
      if (effect.type === "orb") {
        phase = effect.phase;
        if (phase === "listening") quietSince = now();
        schedule();
      }
    },
    event(e) {
      // `speech-stop` stops the player because the user is really talking: it
      // opens the user's turn, and only `speech-end` closes it.
      if (e?.kind === "speech-duck" || e?.kind === "speech-stop") userSpeaking = true;
      // The quiet is counted from whoever stopped last.
      if (e?.kind === "speech-resume" || e?.kind === "speech-end") {
        userSpeaking = false;
        quietSince = now();
      }
      if (e?.kind === "speech-end") {
        const spans = speechUncertain(e.uncertain);
        if (spans.length > 0) uncertainByTurn.set(e.turn, spans);
        else uncertainByTurn.delete(e.turn);
      } else if (e?.kind === "final") {
        const spans = speechUncertain(e.uncertain);
        if (spans.length > 0) {
          const prev = uncertainByTurn.get(e.turn) ?? [];
          uncertainByTurn.set(e.turn, [...prev, ...spans]);
        }
      }
      if (e?.kind === "speech-end" && typeof e.text === "string" && e.text.trim()) marks.mark(e.turn, "speech-end");
      schedule();
    },
    async close() {
      timer?.();
      timer = null;
      unsubscribe?.();
      unsubscribe = null;
      floor = null;
    },
  };
  return front;
}
