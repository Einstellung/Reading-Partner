// Voice input (docs/15): on-device dictation and Kokoro synthesis bridge.

import { invoke } from "@tauri-apps/api/core";
import type { KokoroBridge } from "./kokoro";

export { buildGlossary, glossaryTerms, type GlossarySource } from "./glossary";
export {
  EMPTY_TRANSCRIPT,
  applyDictationEvent,
  hasOnDeviceDictation,
  joinSpeech,
  nativeDictation,
  releaseDictationMicrophone,
  transcriptText,
  type DictationEvent,
  type DictationOptions,
  type DictationSource,
  type Transcript,
} from "./dictation";
export { isHolding, setHolding, subscribeHolding } from "./hold-signal";
export {
  FINISH_TIMEOUT_MS,
  NO_SPEECH_HINT,
  START_TIMEOUT_HINT,
  START_TIMEOUT_MS,
  INITIAL_HOLD_STATE,
  holdReducer,
  type HoldEffect,
  type HoldEvent,
  type HoldResult,
  type HoldState,
  type HoldStatus,
  type Zone,
} from "./hold-machine";
export { errMsg } from "../../platform/std/errors";

// The on-device voice's commands over the real IPC (ai/voice/kokoro.ts takes
// the bridge as a parameter so it runs under bun).
export const kokoroBridge: KokoroBridge = { invoke };
