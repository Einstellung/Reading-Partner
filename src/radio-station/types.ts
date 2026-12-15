import type { PlayheadSnapshot } from "../voice/long-speech";
import type { PlaybackRate } from "../voice/playback";

export type RoleKind = "narrator" | "broadcaster" | "call-in-host" | "roundtable";

export interface VoiceProfile {
  voiceId?: string;
  rate: PlaybackRate;
  language?: string;
}

export interface BroadcastSegment<TMeta = unknown> {
  id: string;
  text: string;
  voice?: Partial<VoiceProfile>;
  meta?: TMeta;
}

export type UtteranceAction = "resume" | "pause" | "skip" | "stop";

export interface UtteranceOutcome {
  reply?: string;
  action: UtteranceAction;
}

export interface RadioRole {
  readonly id: string;
  readonly kind: RoleKind;
  readonly voice: VoiceProfile;
  readonly allowsCallIn: boolean;
  onUtterance?(
    text: string,
    at: { segmentId: string; index: number },
    signal: AbortSignal,
  ): Promise<UtteranceOutcome>;
}

export interface Program<TMeta = unknown> {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly role: RadioRole;
  segmentAt(index: number): BroadcastSegment<TMeta> | null;
  totalSegments(): number | null;
  subscribe?(fn: () => void): () => void;
}

export type AnnouncerStatus =
  | "idle"
  | "playing"
  | "paused"
  | "waiting"
  | "interrupted"
  | "finished"
  | "error";

export type AnnouncerEvent<TMeta = unknown> =
  | {
      kind: "segment-start";
      programId: string;
      index: number;
      segment: BroadcastSegment<TMeta>;
    }
  | {
      kind: "segment-end";
      programId: string;
      index: number;
      segment: BroadcastSegment<TMeta>;
    }
  | {
      kind: "interrupted";
      programId: string;
      index: number;
      reason: "utterance" | "preempted";
    }
  | {
      kind: "status";
      programId: string | null;
      status: AnnouncerStatus;
      error: string | null;
    };

export interface NowPlayingMetadata {
  programId: string;
  title: string;
  subtitle?: string;
  playing: boolean;
  rate: PlaybackRate;
  segmentIndex: number;
  totalSegments: number | null;
}

export interface StationSnapshot {
  readonly programId: string | null;
  readonly title: string | null;
  readonly subtitle: string | null;
  readonly roleKind: RoleKind | null;
  readonly status: AnnouncerStatus;
  readonly playing: boolean;
  readonly duplex: boolean;
  readonly rate: PlaybackRate;
  readonly segmentIndex: number;
  readonly totalSegments: number | null;
  readonly currentSegment: BroadcastSegment | null;
  readonly error: string | null;
  readonly nowPlaying: NowPlayingMetadata | null;
  readonly playhead: PlayheadSnapshot | null;
}
