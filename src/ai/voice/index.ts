// Voice input (docs/15): desktop push-to-talk recording, STT transcription and
// an LLM cleanup pass; on-device dictation; the Kokoro synthesis bridge. This
// barrel also wires the production transport (Tauri http for STT, streamChat for
// cleanup); the pure pieces stay in their own modules for unit testing.

import { invoke } from "@tauri-apps/api/core";
import { streamChat } from "../providers";
import { newRunId } from "../../platform/app/cache-telemetry";
import { cleanTauriFetch } from "../../platform/app/tauri-fetch";
import type { CleanupRunner } from "./cleanup";
import type { SttFetch } from "./stt";
import type { KokoroBridge } from "./kokoro";
import type { TtsEngineBridge } from "./tts-engine";

export {
  DEFAULT_STT_BASE,
  DEFAULT_STT_MODEL,
  getSttKey,
  setSttKey,
  hasSttKey,
  loadSttConfig,
  resolveSttConfig,
  type SttConfig,
} from "./config";
export { transcribe } from "./stt";
export { buildGlossary, glossaryTerms, type GlossarySource } from "./glossary";
export { cleanupTranscript, type CleanupModel } from "./cleanup";
export {
  startRecording,
  stopRecording,
  cancelRecording,
  startSession,
  cutSession,
  stopSession,
  cancelSession,
} from "./recorder";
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
export { holdNativeCall, nativeCallHeld, releasesOnUnmount } from "./call-signal";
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
export {
  INITIAL_PRESS_STATE,
  NEEDS_KEY_HINT,
  beginPress,
  pressReducer,
  type BeginOutcome,
  type PressEffect,
  type PressEvent,
  type PressResult,
  type PressState,
  type PressStatus,
} from "./press-machine";

// STT transport over the app's Tauri fetch so the request bypasses the webview's
// CORS and CSP (connect-src blocks direct cross-origin fetches; the plugin path
// goes over IPC). Works for any https STT host allowed by the http capability.
export const sttFetch: SttFetch = async (url, init) => {
  const res = await cleanTauriFetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
    signal: init.signal,
  });
  return { ok: res.ok, status: res.status, text: () => res.text() };
};

// Cleanup call over the user's existing chat provider, collected from the stream.
export const chatCleanupRunner: CleanupRunner = (model, systemPrompt, userText, signal) =>
  new Promise<string>((resolve, reject) => {
    void streamChat({
      providerId: model.providerId,
      modelId: model.modelId,
      systemPrompt,
      messages: [{ role: "user", text: userText }],
      signal,
      spend: { caller: "voice" },
      // One cleanup pass over one utterance. The runner is handed a model, a
      // prompt and the text and nothing else: there is no session here to
      // continue, and a fresh id per call says that rather than inventing an
      // identity for passes that are not a conversation.
      sessionId: newRunId(),
      reasoning: model.reasoning,
      onDelta: () => {},
      onDone: resolve,
      onError: (m) => reject(new Error(m)),
    });
  });

// The on-device voice's commands over the real IPC (ai/voice/kokoro.ts takes
// the bridge as a parameter so it runs under bun).
export const kokoroBridge: KokoroBridge = { invoke };
export const ttsEngineBridge: TtsEngineBridge = { invoke };

export {
  TTS_ENGINE_COMMANDS,
  checkTtsEngineUpdate,
  engineDownloadState,
  runMossNanoBench,
  selectTtsEngine,
  startTtsEngineDownload,
  ttsEngineStatus,
  type EngineDownloadState,
  type MossNanoBenchArgs,
  type MossNanoFileStatus,
  type MossNanoSource,
  type MossNanoStatus,
  type TtsEngineBridge,
  type TtsEngineEntry,
  type TtsEngineId,
  type TtsEnginesStatus,
} from "./tts-engine";
