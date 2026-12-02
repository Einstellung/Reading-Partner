import { expect, test } from "bun:test";
import { voiceDestination } from "../../../../src/ui/components/companion/voice-destination";

test("filing follows the open book until the reader opens a door conversation", () => {
  expect(voiceDestination("frankenstein", null)).toEqual({ place: "book", bookId: "frankenstein" });
  expect(voiceDestination("frankenstein", { date: "2026-12-01" })).toEqual({ place: "door", date: "2026-12-01" });
  expect(voiceDestination(null, null)).toEqual({ place: "door" });
});
