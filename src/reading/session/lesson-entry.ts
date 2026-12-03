// Into the book's lesson from the page (DESIGN 「读书时点 Lumen = 开这本书的课堂」).
//
// One entry for every door on a book that means "teach me what I am reading":
// Lumen pressed over the page, the top-bar book button, the phone's Learn. It
// opens the book's one thread (book-thread.ts) as the lesson and brings the
// passage at the top of the screen in as the reader's line, unless that
// passage is already the latest one the lesson has — a second press without
// reading on reopens the lesson where it was and adds nothing.
//
// The conversation opens at once and the passage follows when it has been read
// off the page (the book's text can take a while on a first open): entering
// never waits on it.
//
// The shell supplies the io; this decides. Where the last passage is kept: on
// the thread itself, as the newest message carrying `readingHere` — so the
// answer to "same place?" syncs with the conversation and needs no field of
// its own.

import type { Thread } from "../../platform/app/threads";
import { resolveBookThread as resolveFromFile, type BookThreadResult } from "./book-thread";
import { bringsPassage, type ReadingHere } from "./reading-here";

export interface LessonEntryIo {
  resolveBookThread(bookId: string, cancelled: () => boolean): Promise<BookThreadResult>;
  // The book's conversation is already the open call (on screen or parked in
  // the corner card). Null when it is not.
  openBookCall(): { messages: readonly { role: string; readingHere?: ReadingHere }[] } | null;
  // Put the open book call on screen.
  showOpenCall(): void;
  // Open the thread as the lesson now, with the passage to bring in once both
  // it and the conversation are up; null when there is none to bring.
  openThread(thread: Thread, bring: Promise<ReadingHere | null>): void;
  // Bring a passage into the book call already on screen.
  bring(here: ReadingHere): void;
  unreadable(): void;
}

export type LessonEntryResult = "brought" | "reopened" | "unreadable" | "cancelled";

export async function enterLessonFromReading(
  args: { bookId: string; here: Promise<ReadingHere | null>; cancelled?: () => boolean },
  io: LessonEntryIo,
): Promise<LessonEntryResult> {
  const cancelled = args.cancelled ?? (() => false);
  if (io.openBookCall()) {
    io.showOpenCall();
    const here = await args.here;
    if (cancelled()) return "cancelled";
    // Read again: the reader may have said something or hung up meanwhile.
    const open = io.openBookCall();
    if (!here || !open || !bringsPassage(open.messages, here)) return "reopened";
    io.bring(here);
    return "brought";
  }
  const resolved = await io.resolveBookThread(args.bookId, cancelled);
  if (resolved.status === "unreadable") {
    io.unreadable();
    return "unreadable";
  }
  if (resolved.status === "cancelled") return "cancelled";
  const { messages } = resolved.thread;
  const bring = args.here.then((here) => (here && bringsPassage(messages, here) ? here : null));
  io.openThread(resolved.thread, bring);
  return (await bring) ? "brought" : "reopened";
}

export { resolveFromFile as resolveBookThread };

// The door a shell's Lumen press tries first. The reader on screen registers
// its entry while a book is open; the press calls openLessonDoor() and falls
// back to Lumen's own conversation when it answers false (no book open).
type LessonDoor = () => void | LessonEntryResult | Promise<void | LessonEntryResult>;
let lessonDoor: LessonDoor | null = null;

export function registerLessonDoor(door: LessonDoor | null): () => void {
  lessonDoor = door;
  return () => {
    if (lessonDoor === door) lessonDoor = null;
  };
}

export function openLessonDoor(after?: (result: void | LessonEntryResult) => void): boolean {
  if (!lessonDoor) return false;
  const result = lessonDoor();
  if (after) void Promise.resolve(result).then(after, () => after("cancelled"));
  return true;
}
