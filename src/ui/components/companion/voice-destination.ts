import { getBookThread } from "../../../platform/app/threads";
import { resolveBookThread } from "../../../reading/session/book-thread";
import { threadHome, type SessionDocs, type ThreadOwner } from "../../../reading/session/documents";
import type { CallView } from "../../../reading/turn/call-state";
import { doorDate, doorKey, openDoorThread } from "../../../soul/door";
import type { CallThread } from "../../../soul/voice/live/call-transcript";

export interface ReaderVoiceConversation extends CallThread {
  kind: "book" | "lesson" | "mark" | "aside";
  ensure?(): void;
  send?(text: string): void;
}

export function visibleReaderVoiceConversation(
  call: (ThreadOwner & { threadId: string; view: CallView }) | null,
  docs: SessionDocs,
  inLesson: boolean,
): ReaderVoiceConversation | undefined {
  if (!call || call.view === "chat-pip") return undefined;
  const key = threadHome(call, docs);
  if (!key) return undefined;
  const kind = call.aside ? "aside" : call.isBook ? (inLesson ? "lesson" : "book") : "mark";
  return { key, threadId: call.threadId, kind };
}

export type CallDestination =
  | { place: "door"; date?: string }
  | { place: "book"; bookId: string; conversation?: ReaderVoiceConversation };

export function voiceDestination(
  bookId: string | null,
  door: { date?: string } | null,
  conversation?: ReaderVoiceConversation,
): CallDestination {
  if (door) return { place: "door", ...(door.date ? { date: door.date } : {}) };
  return bookId ? { place: "book", bookId, ...(conversation ? { conversation } : {}) } : { place: "door" };
}

/** Keep the phone's default door conversation on the same day as its voice transcript. */
export function phoneCallDestination(destination: CallDestination, startedOn: string | null): CallDestination {
  return destination.place === "door" && destination.date === undefined && startedOn
    ? { place: "door", date: startedOn }
    : destination;
}

export function voiceDestinationKey(destination: CallDestination): string {
  if (destination.place === "door") return doorKey(destination.date ?? doorDate());
  const { bookId, conversation } = destination;
  return conversation ? JSON.stringify([conversation.key, conversation.threadId, conversation.kind]) : bookId;
}

export async function resolveVoiceThread(destination: CallDestination, today = doorDate()): Promise<CallThread> {
  if (destination.place === "door") {
    const date = destination.date ?? today;
    const key = doorKey(date);
    const thread = getBookThread(key) ?? await openDoorThread(date);
    return { key, threadId: thread.id };
  }
  if (destination.conversation) {
    const { key, threadId, ensure } = destination.conversation;
    ensure?.();
    return { key, threadId };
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
