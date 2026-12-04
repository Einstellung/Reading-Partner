import { expect, test } from "bun:test";
import {
  callConversationDestination,
  resolveVoiceThread,
  visibleReaderVoiceConversation,
  voiceDestination,
} from "../../../../src/ui/components/companion/voice-destination";

test("filing follows the open book until the reader opens a door conversation", () => {
  expect(voiceDestination("frankenstein", null)).toEqual({ place: "book", bookId: "frankenstein" });
  expect(voiceDestination("frankenstein", { date: "2026-12-01" })).toEqual({ place: "door", date: "2026-12-01" });
  expect(voiceDestination(null, null)).toEqual({ place: "door" });
});

test("the call keeps filing into its start date when the default door opens after midnight", () => {
  const defaultDoor = voiceDestination(null, null);
  const explicitDoor = voiceDestination(null, { date: "2026-12-02" });
  const book = voiceDestination("frankenstein", null);
  const startedOn = "2026-12-01";

  expect(callConversationDestination(defaultDoor, startedOn)).toEqual({ place: "door", date: "2026-12-01" });
  expect(callConversationDestination(explicitDoor, startedOn)).toBe(explicitDoor);
  expect(callConversationDestination(book, startedOn)).toBe(book);
  expect(callConversationDestination(defaultDoor, null)).toBe(defaultDoor);
});

test("a visible reader conversation keeps its own file and is resolved by id", async () => {
  const docs = { bookId: "book", docId: "supplement" };
  const mark = visibleReaderVoiceConversation({ view: "bubble", threadId: "mark" }, docs, false);
  expect(mark).toEqual({ key: "supplement", threadId: "mark", kind: "mark" });
  const lesson = visibleReaderVoiceConversation({ view: "chat-main", threadId: "book-thread", isBook: true }, docs, true);
  expect(lesson).toEqual({ key: "book", threadId: "book-thread", kind: "lesson" });
  expect(visibleReaderVoiceConversation({ view: "chat-main", threadId: "book-thread", isBook: true }, docs, false)?.kind)
    .toBe("book");
  expect(visibleReaderVoiceConversation({ view: "chat-pip", threadId: "mark" }, docs, false)).toBeUndefined();

  let ensured = false;
  const aside = visibleReaderVoiceConversation({ view: "chat-main", threadId: "aside", aside: {} }, docs, true);
  if (!aside) throw new Error("Missing aside destination");
  const destination = voiceDestination(docs.bookId, null, { ...aside, ensure: () => { ensured = true; } });
  expect(await resolveVoiceThread(destination)).toEqual({ key: "book", threadId: "aside" });
  expect(ensured).toBe(true);
  expect(voiceDestination(docs.bookId, { date: "2026-12-01" }, mark)).toEqual({ place: "door", date: "2026-12-01" });
});
