import { expect, test } from "bun:test";
import {
  phoneCallDestination,
  resolveVoiceThread,
  visibleReaderVoiceConversation,
  voiceDestination,
  voiceDestinationKey,
} from "../../../../src/ui/components/companion/voice-destination";

test("filing follows the open book until the reader opens a door conversation", () => {
  expect(voiceDestination("frankenstein", null)).toEqual({ place: "book", bookId: "frankenstein" });
  expect(voiceDestination("frankenstein", { date: "2026-12-01" })).toEqual({ place: "door", date: "2026-12-01" });
  expect(voiceDestination(null, null)).toEqual({ place: "door" });
});

test("the phone call keeps filing into its start date when the default door opens after midnight", () => {
  const defaultDoor = voiceDestination(null, null);
  const explicitDoor = voiceDestination(null, { date: "2026-12-02" });
  const book = voiceDestination("frankenstein", null);
  const startedOn = "2026-12-01";

  expect(voiceDestinationKey(phoneCallDestination(defaultDoor, startedOn))).toBe("door-2026-12-01");
  expect(phoneCallDestination(explicitDoor, startedOn)).toBe(explicitDoor);
  expect(phoneCallDestination(book, startedOn)).toBe(book);
  expect(phoneCallDestination(defaultDoor, null)).toBe(defaultDoor);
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
  expect(voiceDestinationKey(destination)).not.toBe(voiceDestinationKey(voiceDestination(docs.bookId, null, mark)));
  expect(voiceDestination(docs.bookId, { date: "2026-12-01" }, mark)).toEqual({ place: "door", date: "2026-12-01" });
});
