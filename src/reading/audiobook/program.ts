import {
  createBroadcasterRole,
  type BroadcastSegment,
  type Program,
  type RadioRole,
} from "../../radio-station";
import type { AudiobookCursor, AudiobookLecture } from "./types";

export interface AudiobookSegmentMeta {
  actId: string;
  actIndex: number;
  sentenceId: string;
  sentenceIndex: number;
  cardId: string;
  chainStepId?: string;
  page?: number;
}

export interface AudiobookProgramOptions {
  getLecture: () => AudiobookLecture | null;
  onUtterance?: RadioRole["onUtterance"];
  subscribe?: (fn: () => void) => () => void;
}

function readySegments(
  lecture: AudiobookLecture | null,
): BroadcastSegment<AudiobookSegmentMeta>[] {
  if (!lecture) return [];
  const out: BroadcastSegment<AudiobookSegmentMeta>[] = [];
  for (const [actIndex, act] of lecture.acts.entries()) {
    if (act.status !== "ready") continue;
    for (const [sentenceIndex, sentence] of act.sentences.entries()) {
      out.push({
        id: `${act.id}:${sentence.id}`,
        text: sentence.text,
        meta: {
          actId: act.id,
          actIndex,
          sentenceId: sentence.id,
          sentenceIndex,
          cardId: sentence.cardId,
          ...(sentence.chainStepId ? { chainStepId: sentence.chainStepId } : {}),
          ...(sentence.page !== undefined ? { page: sentence.page } : {}),
        },
      });
    }
  }
  return out;
}

export function cursorToSegmentIndex(
  lecture: AudiobookLecture | null,
  cursor: Pick<AudiobookCursor, "actIndex" | "sentenceIndex">,
): number {
  if (!lecture) return 0;
  let offset = 0;
  for (const [actIndex, act] of lecture.acts.entries()) {
    if (act.status !== "ready") {
      if (actIndex === cursor.actIndex) return offset;
      continue;
    }
    if (actIndex === cursor.actIndex) {
      return offset + Math.max(0, Math.min(cursor.sentenceIndex, Math.max(0, act.sentences.length - 1)));
    }
    offset += act.sentences.length;
  }
  return offset;
}

export function segmentIndexToCursor(
  lecture: AudiobookLecture | null,
  segmentIndex: number,
): Pick<AudiobookCursor, "actIndex" | "sentenceIndex"> {
  if (!lecture || lecture.acts.length === 0) {
    return { actIndex: 0, sentenceIndex: 0 };
  }
  let remaining = Math.max(0, Math.floor(segmentIndex));
  for (const [actIndex, act] of lecture.acts.entries()) {
    if (act.status !== "ready") continue;
    if (remaining < act.sentences.length) {
      return { actIndex, sentenceIndex: remaining };
    }
    remaining -= act.sentences.length;
  }
  const lastReady = [...lecture.acts]
    .map((act, index) => ({ act, index }))
    .reverse()
    .find(({ act }) => act.status === "ready" && act.sentences.length > 0);
  if (!lastReady) return { actIndex: 0, sentenceIndex: 0 };
  return {
    actIndex: lastReady.index,
    sentenceIndex: lastReady.act.sentences.length - 1,
  };
}

/**
 * Adapts a progressive `AudiobookLecture` into a `Program` hosted by a
 * `Broadcaster` role for `src/radio-station`.
 */
export function createAudiobookProgram(
  options: AudiobookProgramOptions,
): Program<AudiobookSegmentMeta> {
  const initial = options.getLecture();
  const role = createBroadcasterRole({
    id: initial ? `audiobook:${initial.bookId}` : "audiobook",
    onUtterance: options.onUtterance,
  });

  return {
    id: initial ? `audiobook:${initial.bookId}` : "audiobook",
    title: initial?.bookTitle ?? "",
    subtitle: initial?.focusPrompt,
    role,
    segmentAt(index: number) {
      const segments = readySegments(options.getLecture());
      return segments[index] ?? null;
    },
    totalSegments() {
      const lecture = options.getLecture();
      if (!lecture || lecture.acts.length === 0) return null;
      const allReady = lecture.acts.every((act) => act.status === "ready");
      return allReady ? readySegments(lecture).length : null;
    },
    subscribe: options.subscribe,
  };
}
