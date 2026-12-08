// Answering the bell (docs/55): the only way a turn starts that the reader did
// not start.
//
// A bell is not a message from the reader and is never written into the
// conversation. It is rendered into one line of prose, put at the end of what
// was said at the door today, and sent; what comes back is the soul talking to
// the reader, and that is what the day's file keeps. So the conversation holds
// only what the soul said, and the next turn replaying it sees a remark that
// arrived out of nowhere — which is what it was.
//
// The order at the end of a bell is the mailbox order the run ledger rests on:
// the reply is on disk, then `delivered`, then `ack`, then the run file's own
// `deliveredAt`. A turn that refused or
// failed acks nothing, and the bell is still queued for the next pass.
//
// Not every bell is a turn. A run a program delegated is answered by the ledger
// alone: acked, stamped, and nothing said (docs/55 step 12). Only its failure
// reaches the reader, as one card to decide about; one whose reader is waiting
// in the conversation it names also gets a turn of one short sentence there.
//
// One at a time: a pass that fired every bell at once would queue a stack of
// turns behind a reader who is in the middle of one.
//
// Every place answers the bell with a turn on the durable runtime
// (docs/soul/87), registered by the shell (registerTurnDelivery). A
// conversation that is busy is waited for: the bell starts its turn once that
// one has landed, and is acked only after.
// Only that bell waits, and any rung after it for the same conversation; the
// pass goes on with the rest.
//
// The door is one of them (reading/turn/door-bell.ts): a bell with nowhere else
// to go is answered by a turn in the day's conversation at the door, on the
// same runtime as the reader's turns there. With no door registered the bell
// stays queued.

import { appBells, BRIEF_MAX, type Bell, type BellStore, type RunDonePayload } from "../legion/bell";
import { appRuns, type RunStore } from "../legion/run";
import { withoutBriefNote } from "../legion/subagent";
import { appData } from "../platform/app/appdata";
import { appendRunConfirmCards, type ThreadAddress } from "./run-confirm-cards";
import { plainBlocks } from "../platform/std/markdown-plain";
import { mathSpans, spanAround } from "../platform/std/inline-math";
import type { Settings } from "../platform/app/settings";
import { appBox, type BoxOrigin, type BoxStore } from "../box";
import { doorDate } from "./door";
import {
  announceVerbatim,
  isVerbatim,
  parseOrigin,
  replyAppender,
  turnDeliverer,
  type TurnDeliverer,
  type TurnDeliveryOutcome,
  type VerbatimLanding,
} from "./delivery";

export interface AnswerBellDeps {
  settings: Settings;
  /** The inbox. The device's own unless a test hands one in. */
  bells?: BellStore;
  /** The hot layer, where an ack is stamped on the run the bell was about. */
  runs?: RunStore;
  /** The Red Box a delivered run leaves an item in. The device's own unless injected. */
  box?: BoxStore;
  /**
   * Reads a file a run pointed at — its brief, its output. AppData unless a
   * test hands one in: legion keeps references and the soul is the layer that
   * may open them.
   */
  readFile?: ReadAppText;
  now?: () => number;
  signal?: AbortSignal;
  /** A turn that could not be taken. The bell stays queued either way. */
  onTrouble?: (bell: Bell, reason: string) => void;
  /** Append the confirmation cards a delivered run left (run-confirm-cards.ts). The live one unless injected. */
  confirmCards?: (runId: string, address: ThreadAddress) => Promise<unknown>;
}

/** Reads one of the app's files. Injected so a test can stub it. */
export type ReadAppText = (path: string) => Promise<string>;

/**
 * How much of what a run produced goes to the model. Wider than BRIEF_MAX
 * because this is the thing the turn is about: the brief only says what was
 * asked, and the turn has to answer the reader out of the product itself.
 */
export const OUTPUT_MAX = 24000;

/**
 * A run's references, read into the text the turn is answered from. A run
 * record holds paths and nothing else (legion/runner/outputs.ts), and a turn
 * has no tool that opens them — so the substance is resolved here, before the
 * turn, and the paths never reach the model.
 */
export interface RunSubstance {
  /** The task the run was given. Null when the brief is not on this device. */
  brief: string | null;
  /** The brief was cut to fit. */
  briefCut: boolean;
  /** What the run produced. Null when it produced nothing, or it is not here. */
  output: string | null;
  /** The output was cut to fit. */
  outputCut: boolean;
  /** The run pointed at an output and this device could not read it. */
  outputMissing: boolean;
}

// A bell's `brief` is whatever the delegator handed the runner. The soul writes
// its briefs to a file and delegates the path (soul/delegate.ts); a delegator
// that has the words in hand — a schedule, a program — rings with the text. So
// a string shaped like one of legion's brief paths is opened, and anything else
// is already the brief.
const BRIEF_PATH = /^legion\/briefs\/\S+$/;

function cap(text: string, max: number): { text: string; cut: boolean } {
  return text.length <= max ? { text, cut: false } : { text: text.slice(0, max), cut: true };
}

/** Open what a finished run pointed at, so the turn is given the substance. */
export async function runSubstance(
  payload: RunDonePayload,
  read: ReadAppText,
): Promise<RunSubstance> {
  let brief: string | null = payload.brief;
  let briefCut = payload.truncated === true;
  if (BRIEF_PATH.test(payload.brief)) {
    const text = await read(payload.brief).catch(() => null);
    if (text === null) {
      brief = null;
      briefCut = false;
    } else {
      const fitted = cap(text.trim(), BRIEF_MAX);
      brief = fitted.text;
      briefCut = fitted.cut;
    }
  }

  if (!payload.output) {
    return { brief, briefCut, output: null, outputCut: false, outputMissing: false };
  }
  const produced = await read(payload.output).catch(() => null);
  if (produced === null) {
    return { brief, briefCut, output: null, outputCut: false, outputMissing: true };
  }
  const fitted = cap(produced.trim(), OUTPUT_MAX);
  return { brief, briefCut, output: fitted.text, outputCut: fitted.cut, outputMissing: false };
}

/**
 * What the model is told a bell is. Flat text, and it says in its first line
 * that legion sent it — a turn that mistook this for the reader speaking would
 * answer the machine instead of the person.
 *
 * A run-done bell is rendered from the substance runSubstance read off the
 * run's paths; without it there is only the brief the bell carries, which for a
 * soul-delegated run is a path and not a sentence.
 *
 * `tellFailure` is a failed program run told to a reader whose card already
 * shows why (Delegator.tellFailure): the turn may say one short sentence on what
 * they can do next, and nothing that repeats the card.
 */
export function renderBell(
  bell: Bell,
  substance?: RunSubstance | null,
  options: { tellFailure?: boolean } = {},
): string {
  const lines = ["[bell from legion — this was not said by the reader]"];
  if (bell.type === "run-failed" && options.tellFailure) {
    const { kind, reason } = bell.payload;
    lines.push(
      `Something the reader asked for in this conversation failed (kind: ${kind}).`,
      "",
      `Why: ${reason}`,
      "",
      "The card in the conversation already shows that it failed and why. Say at most one short sentence, " +
        "telling the reader what they can do about it (for example, send the correct link to take it in again). " +
        "Don't restate why it failed and don't apologise at length. " +
        "Reply in the language this conversation is held in.",
    );
    return lines.join("\n");
  }
  if (bell.type === "run-done") {
    const { kind } = bell.payload;
    const found = substance ?? {
      brief: BRIEF_PATH.test(bell.payload.brief) ? null : bell.payload.brief,
      briefCut: bell.payload.truncated === true,
      output: null,
      outputCut: false,
      outputMissing: bell.payload.output !== undefined,
    };
    lines.push(`A run you delegated has finished (kind: ${kind}).`, "");
    lines.push("What it was asked to do:", "");
    lines.push(found.brief ?? "The task it was given is not on this device.");
    if (found.briefCut) lines.push("", "The task above was cut to fit.");
    const nothing = found.outputMissing
      ? "The output is not on this device."
      : "It left nothing behind.";
    lines.push("", "What it came back with:", "");
    lines.push(found.output ?? nothing);
    if (found.outputCut) lines.push("", "What it came back with was cut to fit here; what is above is the start of it.");
  } else if (bell.type === "run-failed") {
    const { runId, kind, reason } = bell.payload;
    lines.push(
      `A run you delegated failed: ${runId} (kind: ${kind}).`,
      "",
      `Why: ${reason}`,
      "",
      "Nothing is retrying it on its own.",
    );
  } else {
    const { scheduleId, brief, truncated } = bell.payload;
    lines.push(`A schedule came due: ${scheduleId}.`, "", brief);
    if (truncated) lines.push("", "The brief above was cut to fit.");
  }
  lines.push(
    "",
    "Decide what to do about it, and say to the reader only what is worth saying.",
  );
  return lines.join("\n");
}

/** How long a cover may be. One line on a card, and it is never rewritten (docs/60). */
export const COVER_MAX = 120;

/**
 * The first sentence of what the soul said, for the card in the box. Program
 * work, no model call: a second call to summarise one paragraph would cost a
 * turn to say what its first sentence already says.
 */
export function coverOf(reply: string): string {
  // Replies are markdown and the card is a line of text: the first block with
  // its marks off, so a reply that opens on a heading is covered by it.
  const text = plainBlocks(reply)[0] ?? "";
  if (text === "") return "";
  // Math stays as written ($…$) and the card draws it, so neither the sentence
  // end nor the cut may fall inside a formula: `$a. b$` is not a full stop, and
  // a formula that does not fit goes whole, the cut moving to before it.
  const spans = mathSpans(text);
  let end = -1;
  for (const m of text.matchAll(/[.!?。！？](?=\s|$)/gu)) {
    if (!spanAround(spans, m.index)) {
      end = m.index;
      break;
    }
  }
  const first = end === -1 ? text : text.slice(0, end + 1);
  if (first.length <= COVER_MAX) return first;
  let cut = COVER_MAX - 1;
  const inside = spanAround(spans, cut);
  if (inside && inside.start > 0) cut = inside.start;
  return `${first.slice(0, cut).trimEnd()}…`;
}

// Only one pass at a time in this process, whatever calls it — the tick, the
// way up, and a developer ringing a bell by hand all land here.
let pass: Promise<number> | null = null;

// Bells waiting for a busy conversation to land its turn (docs/soul/87), and
// the last delivery waiting on each conversation. A waiting bell outlives the
// pass that started it; the passes after skip it until it settles.
const waiting = new Set<string>();
const waitingOn = new Map<string, Promise<TurnDeliveryOutcome | null>>();

function conversationOf(origin: BoxOrigin): string {
  return origin.place === "book" ? `book:${origin.bookId}:${origin.threadId}` : JSON.stringify(origin);
}

/**
 * Answer whatever is in the inbox, oldest first, and say how many were answered.
 * Cheap when there is nothing: one directory listing and out.
 */
export function answerBell(deps: AnswerBellDeps): Promise<number> {
  pass ??= runPass(deps).finally(() => {
    pass = null;
  });
  return pass;
}

async function runPass(deps: AnswerBellDeps): Promise<number> {
  const bells = deps.bells ?? appBells();
  const runs = deps.runs ?? appRuns();
  const queued = await bells.read();
  if (queued.length === 0) return 0;

  const readFile = deps.readFile ?? ((path: string) => appData.readText(path));
  const now = deps.now ?? Date.now;

  const box = deps.box ?? appBox();
  const confirmCards = deps.confirmCards ?? ((runId: string, address: ThreadAddress) => appendRunConfirmCards(runId, address));

  let answered = 0;
  for (const bell of queued) {
    if (deps.signal?.aborted) break;
    if (waiting.has(bell.id)) continue;
    const at = now();
    const date = doorDate(new Date(at));
    // Where the question was asked (docs/68). A `local` run never reaches a file,
    // so the runner copies its deliverTo onto the bell; a synced run is read off
    // its own record, which is where another device's copy would be. The
    // delegator rides along for the same reason.
    let origin: BoxOrigin | null = null;
    let tellFailure = false;
    if (bell.type !== "wake") {
      const run = await runs.get(bell.payload.runId).catch(() => null);
      const delegator = bell.payload.delegator ?? run?.delegator;
      origin = parseOrigin(bell.payload.deliverTo) ?? parseOrigin(run?.deliverTo);
      // A kind whose output is the answer (docs/companion/136): no turn. The
      // output goes into the conversation as it is and into the box, always.
      if (isVerbatim(bell.payload.kind)) {
        const place = origin ?? { place: "door" as const, date };
        const landing = await landVerbatim(bell, place, { box, readFile, at }).catch((e) => {
          deps.onTrouble?.(bell, e instanceof Error ? e.message : String(e));
          return null;
        });
        // The conversation would not take it: the bell stays queued and nothing was boxed.
        if (!landing) break;
        await bells.delivered(bell.id);
        await bells.ack(bell.id);
        await runs.markDelivered(bell.payload.runId, now()).catch(() => null);
        announceVerbatim(landing);
        answered += 1;
        continue;
      }
      // A program run whose reader is waiting in the conversation it names (a
      // link taken in at the door) has its failure told there, in one sentence,
      // by the turn below; its card shows the rest.
      tellFailure =
        delegator?.kind === "program" &&
        delegator.tellFailure === true &&
        bell.type === "run-failed" &&
        origin !== null;
      // A run a program delegated was nobody's question: the domain that asked
      // for it has already put what came back where it belongs, and there is no
      // conversation waiting on an answer. So no turn, no line in a thread, and
      // nothing in the box — the bell is only acknowledged.
      if (delegator?.kind === "program" && !tellFailure) {
        // Except when it failed. Then the work left nothing behind and nobody
        // would ever know, so it goes in the box as something to decide about,
        // with the error itself as the cover (docs/68).
        if (bell.type === "run-failed") {
          const { runId, kind, reason } = bell.payload;
          await box
            .put({
              boxId: runId,
              source: "run",
              cover: coverOf(reason) || `${kind} failed`,
              origin: { place: "door", date },
              kind,
              runId,
              needsDecision: true,
              at,
            })
            .catch((e) => console.warn(`run ${runId} failed and its box item would not write`, e));
        }
        await bells.delivered(bell.id);
        await bells.ack(bell.id);
        await runs.markDelivered(bell.payload.runId, now()).catch(() => null);
        answered += 1;
        continue;
      }
    }
    // What the run pointed at, read once: the turn is answered out of it and
    // the card in the box carries it.
    const substance =
      bell.type === "run-done" ? await runSubstance(bell.payload, readFile) : null;
    const rendered = renderBell(bell, substance, { tellFailure });
    const runId = bell.type === "wake" ? undefined : bell.payload.runId;
    // Answer the bell with a turn on the place's own runtime (docs/soul/87).
    // "next" when it is answered or waiting for its conversation, "stop" when
    // the turn failed and the queue waits for the next tick, null when there
    // is nothing to answer in there any more.
    const byTurn = async (
      deliver: TurnDeliverer,
      place: BoxOrigin,
      cardOrigin: BoxOrigin,
    ): Promise<"next" | "stop" | null> => {
      // The reply is on disk; the card only where nobody was looking, then the ledger.
      const settle = async (outcome: TurnDeliveryOutcome): Promise<boolean> => {
        if (outcome.status === "failed") {
          deps.onTrouble?.(bell, outcome.reason);
          return false;
        }
        // What the run changed that waits for the reader goes after the reply, as cards to confirm.
        if (runId !== undefined && outcome.address) {
          await confirmCards(runId, outcome.address).catch((e) =>
            console.warn(`run ${runId} was delivered but its confirmation cards would not append`, e),
          );
        }
        if (!outcome.watching && bell.type !== "wake") {
          await box
            .put({
              boxId: bell.payload.runId,
              source: "run",
              cover: coverOf(outcome.reply),
              ...(substance?.output ? { body: substance.output } : {}),
              origin: cardOrigin,
              kind: bell.payload.kind,
              runId: bell.payload.runId,
              needsDecision: bell.type === "run-failed",
              at,
            })
            .catch((e) => console.warn(`run ${bell.payload.runId} was delivered but its box item would not write`, e));
        }
        await bells.delivered(bell.id);
        await bells.ack(bell.id);
        if (runId !== undefined) await runs.markDelivered(runId, now()).catch(() => null);
        return true;
      };
      let parked!: () => void;
      const parking = new Promise<"waiting">((resolve) => (parked = () => resolve("waiting")));
      const start = () =>
        deliver({
          origin: place,
          settings: deps.settings,
          bell: rendered,
          bellId: bell.id,
          ...(runId !== undefined ? { runId } : {}),
          onWait: parked,
          ...(deps.signal ? { signal: deps.signal } : {}),
        }).catch((e): TurnDeliveryOutcome => ({ status: "failed", reason: e instanceof Error ? e.message : String(e) }));
      // Behind a bell already waiting on the same conversation, in the order
      // they rang; not at all after one that failed.
      const target = conversationOf(place);
      const ahead = waitingOn.get(target);
      const delivering = ahead ? ahead.then((before) => (before?.status === "failed" ? null : start())) : start();
      if (ahead) parked();
      const first = await Promise.race([delivering, parking]);
      if (first === "waiting") {
        // The conversation is busy: this bell waits for it on its own and the
        // pass goes on to the next one.
        waiting.add(bell.id);
        waitingOn.set(target, delivering);
        void delivering
          .then((outcome) => (outcome ? settle(outcome) : false))
          .catch((e) => console.warn(`bell ${bell.id} waited for its turn and would not settle`, e))
          .finally(() => {
            waiting.delete(bell.id);
            if (waitingOn.get(target) === delivering) waitingOn.delete(target);
          });
        return "next";
      }
      if (!first) return null;
      if (!(await settle(first))) return "stop";
      answered += 1;
      return "next";
    };
    // The place the run was asked from. Null means there is nothing there to
    // answer in any more, and the bell goes to the door.
    const deliver = origin && bell.type !== "wake" ? turnDeliverer(origin.place) : null;
    if (origin && deliver) {
      const step = await byTurn(deliver, origin, origin);
      if (step === "next") continue;
      if (step === "stop") break;
    }
    // The door: a bell about a run that named no place, or one whose place
    // has nothing to answer in any more, and every wake bell. The day's one
    // conversation at the door; the card goes where the run was asked.
    const door = turnDeliverer("door");
    if (!door) {
      deps.onTrouble?.(bell, "no place is registered to answer the bell at the door");
      break;
    }
    const step = await byTurn(door, { place: "door", date }, origin ?? { place: "door", date });
    if (step === "next") continue;
    break;
  }
  return answered;
}

/**
 * Land one verbatim run: its output appended to the conversation it was asked
 * from, then one box item carrying the same text; or, failed, one box item to
 * decide about and nothing in the conversation. The three copies — the output
 * file, the item's body, the reply — are one text.
 */
async function landVerbatim(
  bell: Exclude<Bell, { type: "wake" }>,
  origin: BoxOrigin,
  deps: { box: BoxStore; readFile: ReadAppText; at: number },
): Promise<VerbatimLanding> {
  const { runId, kind } = bell.payload;
  const failed = async (reason: string): Promise<VerbatimLanding> => {
    const item = await deps.box.put({
      boxId: runId,
      source: "run",
      cover: coverOf(reason) || `${kind} failed`,
      origin,
      kind,
      runId,
      needsDecision: true,
      at: deps.at,
    });
    return { status: "failed", runId, kind, reason, boxItemId: item.id };
  };
  if (bell.type === "run-failed") return failed(bell.payload.reason);
  const substance = await runSubstance(bell.payload, deps.readFile);
  // The runner's note on tool failures stays in the output file and out of what is read aloud.
  const text = substance.output === null ? null : withoutBriefNote(substance.output);
  if (!text) return failed(substance.outputMissing ? "The output is not on this device." : "It left nothing behind.");
  await replyAppender(origin.place)?.({ origin, text, runId, at: deps.at });
  const cover = coverOf(text);
  const item = await deps.box.put({
    boxId: runId,
    source: "run",
    cover,
    body: text,
    origin,
    kind,
    runId,
    needsDecision: false,
    at: deps.at,
  });
  return { status: "done", runId, kind, text, cover, boxItemId: item.id };
}

// The watch's own look, so a run that has just finished in this process can
// have its bell answered now instead of at the next tick.
let lookNow: (() => void) | null = null;

/** Answer the bell now if the watch is running; otherwise nothing. */
export function answerBellSoon(): void {
  lookNow?.();
}

export interface BellWatchDeps {
  /** Read per pass: settings change while the app is open. */
  settings: () => Settings;
  /** How often to look. The shell passes sync's tick, so there is one heartbeat. */
  intervalMs: number;
  onTrouble?: (bell: Bell, reason: string) => void;
}

/**
 * Look in the inbox now and every interval after. Returns the undo.
 *
 * Nothing in the product rings a bell yet (the runner is docs/55 step 7), so in
 * a dev build this also puts `window.__bell` on the page: `scripts/ios-sim.sh
 * eval 'window.__bell.ring("run-done", { runId: "r1", kind: "demo", brief: "…" })'`
 * rings one by hand and the next pass answers it.
 */
export function startBellWatch(deps: BellWatchDeps): () => void {
  const look = (): void => {
    void answerBell({
      settings: deps.settings(),
      ...(deps.onTrouble ? { onTrouble: deps.onTrouble } : {}),
    }).catch((e) => console.warn("bell pass failed", e));
  };
  look();
  const timer = setInterval(look, deps.intervalMs);
  const uninstallBridge = installBellBridge(look);
  lookNow = look;
  return () => {
    if (lookNow === look) lookNow = null;
    clearInterval(timer);
    uninstallBridge();
  };
}

// The dev-only handle on the inbox, on the same channel scripts/ios-sim.sh
// already evaluates JavaScript through (scripts/sim-bridge.ts). Never in a
// production bundle: `import.meta.env.DEV` is false there and the whole block
// is dropped.
function installBellBridge(look: () => void): () => void {
  if (!import.meta.env?.DEV || typeof window === "undefined") return () => {};
  const bridge = {
    ring: async (type: string, payload: Record<string, unknown>) => {
      const bell = await appBells().ring(
        type as "run-done",
        payload as unknown as { runId: string; kind: string; brief: string },
      );
      look();
      return bell;
    },
    read: () => appBells().read(),
    answer: look,
  };
  (window as unknown as Record<string, unknown>).__bell = bridge;
  return () => {
    delete (window as unknown as Record<string, unknown>).__bell;
  };
}
