import { getBookThread } from "../../../platform/app/threads";
import { resolveBookThread } from "../../../reading/session/book-thread";
import { doorDate, doorKey, openDoorThread } from "../../../soul/door";
import type { CallThread } from "../../../soul/voice/live/call-transcript";

export type CallDestination =
  | { place: "door"; date?: string }
  | { place: "book"; bookId: string };

export function voiceDestination(bookId: string | null, door: { date?: string } | null): CallDestination {
  if (door) return { place: "door", ...(door.date ? { date: door.date } : {}) };
  return bookId ? { place: "book", bookId } : { place: "door" };
}

export async function resolveVoiceThread(destination: CallDestination, today = doorDate()): Promise<CallThread> {
  if (destination.place === "door") {
    const date = destination.date ?? today;
    const key = doorKey(date);
    const thread = getBookThread(key) ?? await openDoorThread(date);
    return { key, threadId: thread.id };
  }
  const key = destination.bookId;
  const held = getBookThread(key);
  if (held) return { key, threadId: held.id };
  const result = await resolveBookThread(key);
  if (result.status !== "ok") throw new Error("The book's conversation could not be opened.");
  return { key, threadId: result.thread.id };
}

let phoneThread: { bookId: string; send(text: string): void } | null = null;

export function registerPhoneVoiceThread(bookId: string, send: (text: string) => void): () => void {
  const registration = { bookId, send };
  phoneThread = registration;
  return () => {
    if (phoneThread === registration) phoneThread = null;
  };
}

export function phoneVoiceThread(): typeof phoneThread {
  return phoneThread;
}
