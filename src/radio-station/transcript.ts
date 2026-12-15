import { playheadProgressAt, type PlayheadSnapshot } from "../voice/long-speech";
import type { PlaybackRate } from "../voice/playback";

export type TranscriptPresentationMode = "progressive" | "full";
export type ScrollFollowMode = "following" | "detached";

export interface TranscriptSpeaker {
  id: string;
  label: string;
  role: "ai" | "user" | "system";
}

export interface TranscriptExchangeTurn {
  speaker: TranscriptSpeaker;
  text: string;
  createdAt?: number;
}

export interface TranscriptExchange {
  id: string;
  label?: string;
  turns: readonly TranscriptExchangeTurn[];
}

export interface TranscriptEntry {
  id: string;
  index: number;
  text: string;
  speaker?: TranscriptSpeaker;
  groupKey?: string;
  exchanges?: readonly TranscriptExchange[];
  badge?: string;
  starred?: boolean;
}

export type TranscriptBlock =
  | {
      kind: "prose";
      key: string;
      items: TranscriptEntry[];
    }
  | {
      kind: "active";
      key: string;
      item: TranscriptEntry;
    }
  | {
      kind: "preview";
      key: string;
      item: TranscriptEntry;
    };

export interface BuildTranscriptBlocksOptions {
  activeIndex: number;
  mode?: TranscriptPresentationMode;
  holdPreview?: boolean;
}

export const INK_FEATHER_WIDTH = 3.5;

export function toPlaybackRate(rate: number | undefined): PlaybackRate {
  if (rate === 1.2 || rate === 1.5) return rate;
  return 1;
}

export function inkGlyphOpacity(
  frontier: number,
  glyphIndex: number,
  atRest: boolean,
  featherWidth = INK_FEATHER_WIDTH,
): number {
  if (atRest) return 0.88;
  const delta = frontier - glyphIndex;
  if (delta <= 0) return 0.28;
  if (delta >= featherWidth) return 1;
  const t = delta / featherWidth;
  return 0.28 + 0.72 * (1 - (1 - t) * (1 - t));
}

export function resolveInkFrontier(
  playhead: PlayheadSnapshot | null | undefined,
  activeEntryId: string,
  nowMs: number,
  charCount: number,
  featherWidth = INK_FEATHER_WIDTH,
): number | null {
  if (!playhead || playhead.segmentId !== activeEntryId) return null;
  const progress = playheadProgressAt(playhead, nowMs);
  if (progress === null) return null;
  return progress * (charCount + featherWidth);
}

/**
 * Pure block builder supporting anti-spoiler progressive mode (used in Lecture Hall)
 * and full transcript scroll mode (used in read-aloud & call-in radio shows).
 */
export function buildTranscriptBlocks(
  entries: readonly TranscriptEntry[],
  options: BuildTranscriptBlocksOptions,
): TranscriptBlock[] {
  if (entries.length === 0) return [];

  const mode = options.mode ?? "progressive";
  const hasValidActive =
    options.activeIndex >= 0 && options.activeIndex < entries.length;
  const limit =
    mode === "progressive"
      ? hasValidActive
        ? options.activeIndex + 1
        : entries.length
      : entries.length;

  const blocks: TranscriptBlock[] = [];
  let proseGroup: TranscriptEntry[] = [];
  let proseGroupKey: string | undefined;
  let proseSpeakerId: string | undefined;

  const flushProse = () => {
    if (proseGroup.length === 0) return;
    blocks.push({
      kind: "prose",
      key: `prose:${proseGroup[0]!.id}`,
      items: proseGroup,
    });
    proseGroup = [];
    proseGroupKey = undefined;
    proseSpeakerId = undefined;
  };

  for (let i = 0; i < limit; i += 1) {
    const entry = entries[i]!;
    if (hasValidActive && i === options.activeIndex) {
      flushProse();
      blocks.push({
        kind: "active",
        key: `active:${entry.id}`,
        item: entry,
      });
      continue;
    }

    const groupKey = entry.groupKey ?? entry.id;
    const speakerId = entry.speaker?.id;
    const groupChanged =
      proseGroup.length > 0 &&
      (groupKey !== proseGroupKey || speakerId !== proseSpeakerId);

    if (groupChanged) {
      flushProse();
    }

    proseGroup.push(entry);
    proseGroupKey = groupKey;
    proseSpeakerId = speakerId;

    if (entry.exchanges && entry.exchanges.length > 0) {
      flushProse();
    }
  }
  flushProse();

  if (mode === "progressive" && hasValidActive && !options.holdPreview) {
    const preview = entries[options.activeIndex + 1];
    if (preview) {
      blocks.push({
        kind: "preview",
        key: `preview:${preview.id}`,
        item: preview,
      });
    }
  }

  return blocks;
}

export interface FollowState {
  mode(): ScrollFollowMode;
  isFollowing(): boolean;
  onUserScroll(awayFromAnchor: boolean): ScrollFollowMode;
  jumpToLive(): ScrollFollowMode;
}

/**
 * Tracks whether transcript viewport auto-scroll is following the live speaker
 * or detached because the reader scrolled away manually.
 */
export function createFollowState(
  initial: ScrollFollowMode = "following",
): FollowState {
  let current: ScrollFollowMode = initial;
  return {
    mode: () => current,
    isFollowing: () => current === "following",
    onUserScroll: (awayFromAnchor: boolean) => {
      current = awayFromAnchor ? "detached" : "following";
      return current;
    },
    jumpToLive: () => {
      current = "following";
      return current;
    },
  };
}
