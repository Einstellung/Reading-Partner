// Into the book's classroom from the page: Lumen pressed over the page, the
// top-bar book button, and the phone's Learn all open the book's one thread
// (book-thread.ts) without injecting any passage off the page.

import type { Thread } from "../../platform/app/threads";
import { resolveBookThread as resolveFromFile, type BookThreadResult } from "./book-thread";

export interface LessonEntryIo {
  resolveBookThread(bookId: string, cancelled: () => boolean): Promise<BookThreadResult>;
  // Whether the book's conversation is already the open call (on screen or
  // parked in the corner card).
  hasOpenBookCall(): boolean;
  // Put the open book call on screen.
  showOpenCall(): void;
  // Open the thread as the classroom now.
  openThread(thread: Thread): void;
  unreadable(): void;
}

export type LessonEntryResult = "reopened" | "unreadable" | "cancelled";

export async function enterBookLesson(
  args: { bookId: string; cancelled?: () => boolean },
  io: LessonEntryIo,
): Promise<LessonEntryResult> {
  const cancelled = args.cancelled ?? (() => false);
  if (io.hasOpenBookCall()) {
    io.showOpenCall();
    return "reopened";
  }
  const resolved = await io.resolveBookThread(args.bookId, cancelled);
  if (resolved.status === "unreadable") {
    io.unreadable();
    return "unreadable";
  }
  if (resolved.status === "cancelled") return "cancelled";
  io.openThread(resolved.thread);
  return "reopened";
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
