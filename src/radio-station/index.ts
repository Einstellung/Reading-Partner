export type {
  AnnouncerEvent,
  AnnouncerStatus,
  BroadcastSegment,
  NowPlayingMetadata,
  Program,
  RadioRole,
  RoleKind,
  StationSnapshot,
  UtteranceAction,
  UtteranceOutcome,
  VoiceProfile,
} from "./types";

export {
  createBroadcasterRole,
  createNarratorRole,
  type BroadcasterRoleOptions,
  type NarratorRoleOptions,
} from "./roles";

export {
  Announcer,
  createAnnouncer,
  type AnnouncerOptions,
} from "./announcer";

export {
  createStation,
  radioStation,
  resetRadioStation,
  type Station,
  type TuneOptions,
} from "./station";

export {
  createDuplexInput,
  type DuplexInputController,
  type DuplexInputOptions,
} from "./duplex-input";

export {
  buildTranscriptBlocks,
  createFollowState,
  INK_FEATHER_WIDTH,
  inkGlyphOpacity,
  resolveInkFrontier,
  toPlaybackRate,
  type BuildTranscriptBlocksOptions,
  type FollowState,
  type ScrollFollowMode,
  type TranscriptBlock,
  type TranscriptEntry,
  type TranscriptExchange,
  type TranscriptExchangeTurn,
  type TranscriptPresentationMode,
  type TranscriptSpeaker,
} from "./transcript";
