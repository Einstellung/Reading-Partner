// Public surface of the progressive EPUB audiobook lecture domain
// (`src/reading/audiobook`).

export {
  AUDIOBOOK_LECTURE_VERSION,
  normalizeAudiobookLecture,
  type AudiobookAct,
  type AudiobookActStatus,
  type AudiobookBoardCard,
  type AudiobookCardKind,
  type AudiobookChainCard,
  type AudiobookChainStep,
  type AudiobookComparisonColumn,
  type AudiobookCursor,
  type AudiobookEvidenceCard,
  type AudiobookLecture,
  type AudiobookPinnedQa,
  type AudiobookQaTurn,
  type AudiobookSentence,
  type AudiobookThesisCard,
} from "./types";

export {
  appendPinnedQa,
  audiobookBookIdOf,
  audiobookFile,
  deleteAudiobookLecture,
  loadAudiobookLecture,
  saveAudiobookLecture,
  toggleSentenceStar,
  updateAudiobookCursor,
} from "./store";

export {
  generateAudiobookLecture,
  prepareAudiobookFirstAct,
  startAudiobookGeneration,
  type AudiobookGenerationInput,
  type AudiobookGeneratorDeps,
} from "./generator";

export {
  askAudiobookQuestion,
  AUDIOBOOK_RESUME_TOKEN,
  gateResumeToken,
  isResumeReply,
  registerAudiobookDemoHandlers,
  summarizeQaForPin,
  type AudiobookDemoHandlers,
  type AudiobookPinInput,
  type AudiobookQaDeps,
  type AudiobookQuestionInput,
} from "./qa";

export {
  AudiobookPlayer,
  createCadenceSpeaker,
  createDefaultSpeakSentence,
  estimateSpeechDurationMs,
  type AudiobookPlaybackRate,
  type AudiobookPlayerOptions,
  type AudiobookPlayerSnapshot,
  type SpeakSentence,
} from "./player";

export {
  SPEAK_PUSH_BATCH,
  SPEECH_EVENT,
  createNativeSpeakSentence,
  createNativeSpeechStream,
  createSentenceSpeechStream,
  prepareTextForSpeech,
  type NativeSpeakOptions,
  type NativeSpeechEvent,
  type NativeSpeechStreamOptions,
  type NativeTtsBridge,
  type SpeechStream,
} from "./native-tts";

export {
  createAudiobookProgram,
  cursorToSegmentIndex,
  segmentIndexToCursor,
  type AudiobookProgramOptions,
  type AudiobookSegmentMeta,
} from "./program";

export {
  AUDIOBOOK_TOOL_PROMPT,
  START_AUDIOBOOK_TOOL,
  buildAudiobookTools,
} from "./tool";

export {
  classifyAudiobookUtterance,
  normalizeUtterance,
  type AudiobookVoiceIntent,
} from "./voice-intent";
