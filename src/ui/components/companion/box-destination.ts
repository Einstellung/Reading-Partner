export type BoxTapDestination = "door-chat" | "reader-chat" | "open-lesson" | "open-door";

/** The open conversation owns a delivery; a bare reader enters through its lesson. */
export function boxTapDestination({
  doorOpen,
  readerChatOpen,
  readingBook,
}: {
  doorOpen: boolean;
  readerChatOpen: boolean;
  readingBook: boolean;
}): BoxTapDestination {
  if (doorOpen) return "door-chat";
  if (readerChatOpen) return "reader-chat";
  return readingBook ? "open-lesson" : "open-door";
}
