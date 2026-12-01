// Live wiring of dream: the two stores it reads, the state file and the run
// record it keeps, and the real model call.
//
// The entry point is runDreamIfOwed, and the only caller is the memory round
// (src/presence/round.ts), which every device runs and which only asks while the
// app is in front, its first sync pass has landed and no turn is running. What
// counts as owed is schedule.ts.

import { isAiDisabled } from "../../platform/ai-access/state";
import { appData } from "../../platform/app/appdata";
import { writeTextAtomic } from "../../platform/app/atomic-fs";
import { currentDeviceId } from "../../platform/app/device";
import { logEvent } from "../../platform/app/events";
import { localDate } from "../../platform/std/day";
import { AI_EVENT_TOPIC } from "../../platform/app/structured-output";
import { callModel, resolveModel } from "../../ai/model-call";
import { sendFailureReport } from "../live/failure-report";
import { observationFs } from "../live/live";
import {
  addEvidence,
  createStatement,
  listStatements,
  markSuperseded,
  supersede,
} from "../live/statements";
import { ObservationFileStore } from "../observations/store";
import type { Observation } from "../observations/types";
import { selectDreamCandidates } from "./candidates";
import { createDreamGate } from "./gate";
import { dreamFailureReport, runDream, type DreamFailure, type DreamResult } from "./run";
import {
  DREAM_RUNS_DIR,
  dreamRunPath,
  parseDreamRun,
  readByAnyDevice,
  type DreamRunRecord,
} from "./runs";
import {
  DREAM_STATE_FILE,
  EMPTY_DREAM_STATE,
  afterAttempt,
  dreamFailureCapReached,
  dreamGapElapsed,
  isDreamOwed,
  type DreamState,
} from "./schedule";

// An unreadable or absent state file reads as "never ran". This is one
// device's own waterline, not content: losing it costs one extra pass over an
// input the last one already saw, and that pass writes the file back. A field
// an older build wrote (lastRunDay) is ignored.
function parseFailure(v: unknown): DreamFailure | null {
  if (typeof v !== "object" || v === null) return null;
  const { name, message } = v as { name?: unknown; message?: unknown };
  return typeof name === "string" && typeof message === "string" ? { name, message } : null;
}

async function loadDreamState(): Promise<DreamState> {
  try {
    if (!(await appData.exists(DREAM_STATE_FILE))) return EMPTY_DREAM_STATE;
    const parsed = JSON.parse(await appData.readText(DREAM_STATE_FILE)) as Partial<DreamState>;
    return {
      lastInputHash: typeof parsed.lastInputHash === "string" ? parsed.lastInputHash : null,
      lastOutcome:
        parsed.lastOutcome === "merged" ||
        parsed.lastOutcome === "no-change" ||
        parsed.lastOutcome === "failed"
          ? parsed.lastOutcome
          : null,
      lastRunAt: typeof parsed.lastRunAt === "number" ? parsed.lastRunAt : null,
      lastError: parseFailure(parsed.lastError),
      failureDay: typeof parsed.failureDay === "string" ? parsed.failureDay : null,
      failuresToday:
        typeof parsed.failuresToday === "number" && parsed.failuresToday > 0
          ? Math.floor(parsed.failuresToday)
          : 0,
    };
  } catch {
    return EMPTY_DREAM_STATE;
  }
}

async function saveDreamState(state: DreamState): Promise<void> {
  await writeTextAtomic(DREAM_STATE_FILE, JSON.stringify(state, null, 2));
}

// Every device's record of its last dream. A file that will not read is one
// device's record missing, which at worst is one extra run.
async function readDreamRuns(): Promise<DreamRunRecord[]> {
  const entries = await appData.readDir(DREAM_RUNS_DIR).catch(() => []);
  const out: DreamRunRecord[] = [];
  for (const e of entries) {
    if (!e.isFile || !e.name.endsWith(".json")) continue;
    const text = await appData.readText(`${DREAM_RUNS_DIR}/${e.name}`).catch(() => null);
    const record = text === null ? null : parseDreamRun(text);
    if (record) out.push(record);
  }
  return out;
}

// Through the atomic writer: the write listeners are how a synced file leaves
// this device.
async function writeDreamRun(record: DreamRunRecord): Promise<void> {
  await appData.mkdirp(DREAM_RUNS_DIR);
  await writeTextAtomic(dreamRunPath(record.deviceId), JSON.stringify(record, null, 2));
}

// Every observation there is. Statements are not scoped to a topic, so neither
// is the input a dream reads; a store that will not open is an empty input
// rather than a failed one, the same posture collectGuessEvidence takes to a bad
// read.
async function allObservations(): Promise<Observation[]> {
  return await new ObservationFileStore(observationFs).list().catch((): Observation[] => []);
}

// The one gate for this process, held across every entry point that calls in —
// start-up, foreground and the five-minute tick all reach the same object.
const gate = createDreamGate();

/**
 * One dream, if one is owed. Never throws: this rides the memory round's
 * five-minute tick (src/presence/round.ts), and a dream that cannot run must
 * not take the round's schedule down with it.
 */
export async function runDreamIfOwed(now = Date.now()): Promise<DreamResult | null> {
  // The record below is filed under this id; before device.json is read there
  // is no id to file it under.
  const deviceId = currentDeviceId();
  if (!deviceId) return null;
  // This account's AI switch is off (platform/ai-access): no attempt, so nothing
  // counts toward the day's failures and nothing is reported.
  if (await isAiDisabled().catch(() => false)) return null;
  // Turned away rather than queued: three entry points fire within seconds of a
  // launch, and a queue would run once per caller (gate.ts).
  if (!gate.enter(now)) return null;
  let finished = false;
  try {
    const state = await loadDreamState();
    const today = localDate(now);
    // Three failures today: no more attempts until tomorrow (schedule.ts).
    if (dreamFailureCapReached(state, today)) return null;
    if (!dreamGapElapsed(state.lastRunAt, now)) return null;
    const [observations, statements, records] = await Promise.all([
      allObservations(),
      listStatements(),
      readDreamRuns(),
    ]);
    // The same selection runDream makes from the same lists, read here for the
    // ids: what is owed and what the record says was read are both these.
    const offered = selectDreamCandidates({ observations, statements }).observations.map((o) => o.id);
    if (!isDreamOwed(offered, readByAnyDevice(records))) return null;

    const result = await runDream(
      { observations, statements, lastInputHash: state.lastInputHash },
      ({ systemPrompt, task }) =>
        callModel(
          "prep",
          "plan",
          systemPrompt,
          task,
          { signal: new AbortController().signal, onProgress: () => {} },
          // Planning like every other pipeline call, and the one whose spend has
          // to be readable on its own: it is background upkeep, not a reader
          // waiting on an answer.
          { spend: { caller: "distill" } },
        ),
      { createStatement, addEvidence, supersede, markSuperseded },
    );
    // Turned off while the call was out: not an attempt either.
    if (result.outcome === "failed" && (await isAiDisabled().catch(() => false))) return null;
    // Marked here rather than after the writes below: the gap is between
    // looks, and a state file that would not save must not buy a second one.
    finished = true;

    // The attempt is recorded whatever happened, so the gap holds after a
    // failure too. The hash is the waterline and only an outcome entitled to
    // advance it carries one (run.ts).
    await saveDreamState({
      lastInputHash: result.inputHash ?? state.lastInputHash,
      lastOutcome: result.outcome,
      lastRunAt: now,
      ...afterAttempt(state, result.outcome, result.failure ?? null, today),
    });
    // A failed run read nothing: no record, so the same observations still
    // count as unread at the next check once the gap is behind it.
    if (result.outcome !== "failed") await writeDreamRun({ deviceId, lastRunAt: now, read: offered });
    logEvent(AI_EVENT_TOPIC, "dream-run", {
      outcome: result.outcome,
      candidates: result.candidates,
      written: result.written,
      dropped: result.dropped,
      ...(result.outcome === "failed"
        ? {
            errorName: result.failure?.name ?? null,
            errorMessage: result.failure?.message ?? null,
          }
        : {}),
    });
    // After the local record, and not awaited: the report reads the model the
    // call was for and goes to the backend on its own (docs/platform/723).
    if (result.outcome === "failed") {
      void resolveModel("prep")
        .catch(() => null)
        .then((model) => sendFailureReport(dreamFailureReport(result, model, now)));
    }
    return result;
  } catch (e) {
    console.warn("the dream pass failed", e);
    return null;
  } finally {
    gate.leave(now, finished);
  }
}
