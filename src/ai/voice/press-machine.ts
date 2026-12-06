// The push-to-talk gesture as a pure state machine (docs/15, docs/1021).
// Covers:
//   1. A release during arming must let the recording start and then
//      immediately cancel it — see `aborting`.
//   2. Leaving the button arms cancel only while actually recording; during
//      arming a leave means nothing.
//   3. Unmounting mid-recording cancels exactly once.
//
// The component keeps pointer binding, the elapsed-seconds timer and JSX.

import { errMsg } from "../../platform/std/errors";
// One line for both voice paths: holding the button and getting nothing back
// reads the same whether the mic was the desktop's or the phone's.
import { NO_SPEECH_HINT } from "./hold-machine";

export { NO_SPEECH_HINT };

export type PressStatus =
  | "idle"
  // pressed; config load / recorder start in flight.
  | "arming"
  // released (or gone) while still arming: tear down whatever arming produces.
  | "aborting"
  | "recording"
  | "transcribing";

export interface PressState {
  status: PressStatus;
  cancelArmed: boolean;
}

export const INITIAL_PRESS_STATE: PressState = { status: "idle", cancelArmed: false };

export type PressEvent =
  | { type: "down" }
  | { type: "up" }
  | { type: "leave" }
  | { type: "enter" }
  | { type: "escape" }
  // the recorder is running.
  | { type: "started" }
  // the press or the pipeline gave up; `message` is the hint to show, or null
  // for a silent give-up.
  | { type: "failed"; message: string | null }
  | { type: "transcribed"; text: string }
  | { type: "unmount" };

export type PressEffect =
  // start on-device dictation.
  | { type: "begin" }
  | { type: "cancel" }
  // stop dictation and insert transcript.
  | { type: "transcribe" }
  | { type: "insert"; text: string }
  | { type: "hint"; message: string | null };

export interface PressResult extends PressState {
  effects: PressEffect[];
}

function next(status: PressStatus, cancelArmed: boolean, effects: PressEffect[] = []): PressResult {
  return { status, cancelArmed, effects };
}

function stay(state: PressState): PressResult {
  return { status: state.status, cancelArmed: state.cancelArmed, effects: [] };
}

// A failure anywhere in the press reports its hint and returns to idle — including
// from `aborting`, which is what keeps a keyless quick tap from failing silently.
function failed(message: string | null): PressResult {
  return next("idle", false, message === null ? [] : [{ type: "hint", message }]);
}

export function pressReducer(state: PressState, event: PressEvent): PressResult {
  if (event.type === "unmount") {
    // Only a live recording owns something the app must release.
    if (state.status === "recording") return next("idle", false, [{ type: "cancel" }]);
    // Still arming: stay in aborting so the recording that is about to start
    // gets cancelled when it does.
    if (state.status === "arming" || state.status === "aborting") return next("aborting", false);
    return next("idle", false);
  }

  switch (state.status) {
    case "idle":
      if (event.type === "down") {
        return next("arming", false, [{ type: "hint", message: null }, { type: "begin" }]);
      }
      return stay(state);

    case "arming":
      switch (event.type) {
        // Released before the recorder came up; the cancel waits for `started`.
        case "up":
        case "escape":
          return next("aborting", false);
        // Whatever arming decided about cancel carries over — nothing here sets
        // it, because a leave arms cancel only while recording.
        case "started":
          return next("recording", state.cancelArmed);
        case "failed":
          return failed(event.message);
        default:
          return stay(state);
      }

    case "aborting":
      switch (event.type) {
        case "started":
          return next("idle", false, [{ type: "cancel" }]);
        case "failed":
          return failed(event.message);
        default:
          return stay(state);
      }

    case "recording":
      switch (event.type) {
        case "up":
          return state.cancelArmed
            ? next("idle", false, [{ type: "cancel" }])
            : next("transcribing", false, [{ type: "transcribe" }]);
        case "escape":
          return next("idle", false, [{ type: "cancel" }]);
        case "leave":
          return next("recording", true);
        case "enter":
          return next("recording", false);
        default:
          return stay(state);
      }

    case "transcribing":
      switch (event.type) {
        case "transcribed": {
          const text = event.text.trim();
          return next("idle", false, [
            text ? { type: "insert", text } : { type: "hint", message: NO_SPEECH_HINT },
          ]);
        }
        case "failed":
          return failed(event.message);
        default:
          return stay(state);
      }
  }
}

// The arming half of a press. `aborted` reads the machine's current status so
// a quick tap released before dictation starts gives up cleanly.
export interface BeginPressDeps {
  aborted(): boolean;
  startRecording(): Promise<void>;
}

export type BeginOutcome =
  | { type: "started" }
  | { type: "failed"; message: string | null };

export async function beginPress(deps: BeginPressDeps): Promise<BeginOutcome> {
  if (deps.aborted()) return { type: "failed", message: null };
  try {
    await deps.startRecording();
  } catch (e) {
    return { type: "failed", message: errMsg(e) };
  }
  return { type: "started" };
}
