import { readGuardedJson, writeTextAtomic } from "../../platform/app/atomic-fs";
import { removeRecordFiles } from "../../platform/app/record-store";
import { createSerialQueue } from "../../platform/app/serial-queue";
import {
  normalizeAudiobookLecture,
  type AudiobookCursor,
  type AudiobookLecture,
  type AudiobookPinnedQa,
} from "./types";

const prefix = "audiobook-";
const suffix = ".json";

// Serialize edits and guarded reads, which can also move a file into quarantine.
const queue = createSerialQueue();

export function audiobookFile(bookId: string): string {
  return `${prefix}${bookId}${suffix}`;
}

export function audiobookBookIdOf(fileName: string): string | null {
  if (!fileName.startsWith(prefix) || !fileName.endsWith(suffix)) return null;
  return fileName.slice(prefix.length, -suffix.length) || null;
}

export function loadAudiobookLecture(bookId: string): Promise<AudiobookLecture | null> {
  return queue.run(async () => {
    const read = await readGuardedJson(audiobookFile(bookId), normalizeAudiobookLecture);
    return read.status === "ok" ? read.value : null;
  });
}

function writeLecture(file: string, lecture: AudiobookLecture): Promise<void> {
  return writeTextAtomic(file, JSON.stringify(lecture, null, 2));
}

export function saveAudiobookLecture(lecture: AudiobookLecture): Promise<void> {
  const file = audiobookFile(lecture.bookId);
  return queue.run(() => writeLecture(file, lecture));
}

function editLecture(
  bookId: string,
  updatedAt: number,
  change: (lecture: AudiobookLecture) => boolean,
): Promise<AudiobookLecture | null> {
  return queue.run(async () => {
    const file = audiobookFile(bookId);
    const read = await readGuardedJson(file, normalizeAudiobookLecture);
    if (read.status === "corrupt" && read.savedAs === null) {
      throw new Error(`${file} could not be read`);
    }
    if (read.status !== "ok") return null;
    const lecture = read.value;
    if (change(lecture)) {
      lecture.updatedAt = updatedAt;
      await writeLecture(file, lecture);
    }
    return lecture;
  });
}

function clampIndex(index: number, count: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.floor(index)), Math.max(0, count - 1));
}

export function updateAudiobookCursor(
  bookId: string,
  cursor: Pick<AudiobookCursor, "actIndex" | "sentenceIndex"> & { updatedAt?: number },
): Promise<AudiobookLecture | null> {
  const updatedAt = cursor.updatedAt ?? Date.now();
  return editLecture(bookId, updatedAt, (lecture) => {
    const actIndex = clampIndex(cursor.actIndex, lecture.acts.length);
    const sentenceIndex = clampIndex(
      cursor.sentenceIndex,
      lecture.acts[actIndex]?.sentences.length ?? 0,
    );
    lecture.cursor = { actIndex, sentenceIndex, updatedAt };
    return true;
  });
}

export function toggleSentenceStar(
  bookId: string,
  actId: string,
  sentenceId: string,
  now = Date.now(),
): Promise<AudiobookLecture | null> {
  return editLecture(bookId, now, (lecture) => {
    const act = lecture.acts.find((item) => item.id === actId);
    const sentence = act?.sentences.find((item) => item.id === sentenceId);
    if (!sentence) return false;
    sentence.starred = !sentence.starred;
    return true;
  });
}

export function appendPinnedQa(
  bookId: string,
  qa: AudiobookPinnedQa,
  now = Date.now(),
): Promise<AudiobookLecture | null> {
  return editLecture(bookId, now, (lecture) => {
    const index = lecture.pinnedQas.findIndex((item) => item.id === qa.id);
    const pinnedQas = lecture.pinnedQas.filter((item) => item.id !== qa.id);
    pinnedQas.splice(index < 0 ? pinnedQas.length : index, 0, qa);
    lecture.pinnedQas = pinnedQas;
    return true;
  });
}

export function deleteAudiobookLecture(bookId: string): Promise<void> {
  return queue.run(() => removeRecordFiles([audiobookFile(bookId)]));
}
