// The paper a book opens on before the reader has picked one. The app's theme
// already says what the screen around the book looks like; opening a book in
// the dark theme onto a white page is the one bright rectangle in a dark room.
// So until this device holds a choice of its own, the paper follows the theme:
// dark on dark, the paper tint on paper, white otherwise. Once the reader picks
// (or changes anything in the Display sheet, which writes the whole display),
// their choice is what is read.
import type { FlowDisplay, FlowDisplayStore, FlowPaperName } from "../../../../reading/epub/flow/flow-display";
import type { AppTheme } from "../../base/paper-tint";

export function paperForTheme(theme: AppTheme): FlowPaperName {
  return theme === "dark" ? "dark" : theme === "paper" ? "paper" : "white";
}

// Whether this device holds a display the reader wrote. A storage that throws
// holds nothing.
export function hasStoredDisplay(store: FlowDisplayStore | null, key: string): boolean {
  try {
    return (store?.getItem(key) ?? null) !== null;
  } catch {
    return false;
  }
}

// The display as read, with its paper taken from the theme when nothing was
// stored (the read then returned the defaults).
export function followThemeUntilChosen(read: FlowDisplay, stored: boolean, theme: AppTheme): FlowDisplay {
  return stored ? read : { ...read, paper: paperForTheme(theme) };
}
