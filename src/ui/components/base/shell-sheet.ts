// The iPad and desktop shell's sheet (docs/51): off the book, the pages beside
// the sidebar sit on --sheet as a sheet with rounded corners, inset from
// the ground's top, right and bottom edges, and the sidebar stands on the
// ground (--shell-ground) beside it. The reader keeps its own bar and desk.
//
// App.tsx publishes the inset as a property on the root while the sheet is
// drawn. What stands over the sheet from outside the column (Lumen's row, his
// door page) reads it in CSS; the reader and the phone leave it unset, and
// everything falls back to the window's edges.

import { useLayoutEffect } from "react";

export const SHEET_INSET_PROPERTY = "--shell-sheet-inset";
export const SHEET_INSET_PX = 8;
export const SHEET_RADIUS_PX = 22;

/** The inset where the sheet is drawn, 0px where it is not. */
export const SHEET_INSET = `var(${SHEET_INSET_PROPERTY}, 0px)`;

/** Publish the inset while `drawn`. */
export function useShellSheet(drawn: boolean): void {
  useLayoutEffect(() => {
    if (!drawn) return;
    const root = document.documentElement;
    root.style.setProperty(SHEET_INSET_PROPERTY, `${SHEET_INSET_PX}px`);
    return () => {
      root.style.removeProperty(SHEET_INSET_PROPERTY);
    };
  }, [drawn]);
}

/**
 * The column beside the sidebar drawn as the sheet: my-2 and mr-2 are
 * SHEET_INSET_PX, and the radius is SHEET_RADIUS_PX. The sidebar beside it
 * brings its own room on the left.
 */
export const SHEET_CLASS = "relative min-w-0 flex-1 my-2 mr-2 overflow-hidden rounded-[22px] bg-sheet [--page:var(--sheet)]";
