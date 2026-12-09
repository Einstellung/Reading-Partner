// Which book a reader change is about, for book-flight/flight.ts: the shelf
// path of the cover a book was opened from, and which of the session's names
// puts the reader up under the cover flying in.
//
// The session names the reader twice on the way in (reading/session/
// open-book.ts): once before the book is read, so the reader is on screen and
// says "Rendering…", and once after the pane is mounted with the book in it.
// The reader goes up under the flight on the first; the pane's content is held
// until its first screen is painted (first-screen.ts), which is when the cover
// lifts off it. The second name is the same name again and is dropped.
export interface OpeningGate {
  // A book is being opened from the shelf, from the cover at this path.
  opening(path: string): void;
  // An open was aborted before the session named the book.
  cancel(): void;
  // The session put a name up (null: the reader closed).
  title(name: string | null): void;
  // The shelf path of the book on screen, for the way back into its cover.
  current(): string | null;
}

export function createOpeningGate(
  show: (path: string | null, name: string) => void,
  plain: (name: string | null) => void,
): OpeningGate {
  let opening: string | null = null;
  let onScreen: string | null = null;
  let shown: string | null = null;
  return {
    opening(path) {
      opening = path;
    },
    cancel() {
      opening = null;
    },
    title(name) {
      if (name === null) {
        // The way back has already asked current(); the next book is opened
        // from wherever it is opened from.
        opening = null;
        onScreen = null;
        shown = null;
        plain(null);
        return;
      }
      if (opening !== null) {
        onScreen = opening;
        opening = null;
        shown = name;
        show(onScreen, name);
        return;
      }
      if (name === shown) return;
      shown = name;
      plain(name);
    },
    current() {
      return opening ?? onScreen;
    },
  };
}
