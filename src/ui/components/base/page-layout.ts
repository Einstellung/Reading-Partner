// One grid for every top-level page (docs/ui/1023-栅格与节奏.md): Today, Topics
// and a topic, Settings, and their phone forms. One column, one left edge, one
// title block; what is narrower than the column (the settings panels, Today's
// hero) sits at its left edge rather than being re-centred.
//
// The page itself — where the title, the section nav and the scroller sit — is
// base/PageScaffold.tsx, built from these strings and base/page-scaffold.ts.
// The screens start under Lumen's row (App sets their top to the larger of
// --lumen-free-room and the shell sheet's --shell-sheet-tools-room,
// base/shell-sheet.ts), so PAGE_TOP is the gap below it, not a distance from
// the window's edge.

// The column: centred, one width, gutters that step up with the window (the
// safe-area forms take the larger of the gap and the inset).
export const PAGE_WIDTH = "mx-auto w-full max-w-[1120px]";
export const PAGE_GUTTER_X = "pl-safe-4 pr-safe-4 sm:pl-safe-8 sm:pr-safe-8 lg:pl-safe-10 lg:pr-safe-10";
export const PAGE_TOP = "pt-4 sm:pt-8";
export const PAGE_BOTTOM = "pb-safe-12";
// The column without its top and bottom, for a band that sets its own (the
// scaffold's fixed header over its scrolling content).
export const PAGE_FRAME = `${PAGE_WIDTH} ${PAGE_GUTTER_X}`;
export const PAGE_COLUMN = `${PAGE_FRAME} ${PAGE_TOP} ${PAGE_BOTTOM}`;

// A page's name: a small line above it, the name in the display face, and an
// optional line under it. Smaller on a phone-width window, where the display
// size would wrap most names.
export const PAGE_EYEBROW = "block text-meta font-semibold uppercase tracking-[0.1em] text-muted-foreground";
export const PAGE_TITLE =
  "mx-0 mt-1 mb-0 font-display text-title font-semibold tracking-[-0.02em] text-foreground sm:text-display";
export const PAGE_SUB = "mx-0 mt-1 mb-0 text-ui text-muted-foreground sm:mt-2";
// The title block and the page's own actions beside it, bottom-aligned, and the
// gap between that block and what follows it.
export const PAGE_HEAD = "flex items-end gap-4";
export const PAGE_HEAD_GAP = "pb-4 sm:pb-6";

// Between the page's sections.
export const PAGE_SECTION = "mt-section";
