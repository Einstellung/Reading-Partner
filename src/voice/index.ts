import { invoke } from "@tauri-apps/api/core";
import type { KokoroBridge } from "./kokoro";
import type { TtsEngineBridge } from "./tts-engine";

export {
  createVoiceArbiter,
  resetVoiceArbiter,
  voiceArbiter,
  type AcquireVoiceRequest,
  type ActiveVoiceMode,
  type VoiceArbiter,
  type VoiceChannelMode,
  type VoiceChannelState,
  type VoiceLease,
  type VoiceLeaseOwner,
} from "./arbiter";

export {
  SPEAK_BEGIN,
  SPEAK_CLOSE,
  SPEAK_PUSH,
  SPEAK_STOP,
  SPEECH_EVENT,
  VOICE_PLUGIN,
  createNativeSpeakSentence,
  createNativeSpeechStream,
  createPlaybackSession,
  createSentenceSpeechStream,
  prepareTextForSpeech,
  type NativeSpeakOptions,
  type NativeSpeechEvent,
  type NativeSpeechStreamOptions,
  type NativeTtsBridge,
  type PlaybackRate,
  type PlaybackSession,
  type PlaybackSessionOptions,
  type SpeakSentenceFn,
  type SpeechStream,
} from "./playback";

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
export { errMsg } from "../platform/std/errors";
export {
  INITIAL_PRESS_STATE,
  beginPress,
  pressReducer,
  type BeginOutcome,
  type PressEffect,
  type PressEvent,
  type PressResult,
  type PressState,
  type PressStatus,
} from "./press-machine";

// The on-device voice's commands over the real IPC (voice/kokoro.ts takes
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

export {
  PLAYHEAD_EVENT,
  SET_NOW_PLAYING,
  SPEAK_PAUSE,
  SPEAK_POSITION,
  SPEAK_PUSH_BATCH,
  SPEAK_RESUME,
  createLongSpeechSession,
  playheadProgressAt,
  type LongSpeechBridge,
  type LongSpeechClock,
  type LongSpeechOptions,
  type LongSpeechSession,
  type LongSpeechStatus,
  type NativePlayheadEvent,
  type NativeSpeechPosition,
  type NowPlayingMeta,
  type PlayheadSnapshot,
  type QueuedSpeechSegment,
  type RemoteControlAction,
} from "./long-speech";

export {
  createVoiceReadiness,
  resetVoiceReadiness,
  voiceReadiness,
  type VoiceGateSource,
  type VoiceReadinessClock,
  type VoiceReadinessController,
  type VoiceReadinessDeps,
  type VoiceReadinessPhase,
  type VoiceReadinessRequest,
  type VoiceReadinessSnapshot,
} from "./readiness";
