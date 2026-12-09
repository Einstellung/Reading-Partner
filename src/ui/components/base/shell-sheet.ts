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
// DoorChat applies the same radius as the sheet's --r-window token.
export const SHEET_RADIUS_PX = 32;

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
 * SHEET_INSET_PX, and rounded-window reads --r-window. The sidebar beside it
 * brings its own room on the left.
 */
export const SHEET_CLASS = "relative min-w-0 flex-1 my-2 mr-2 overflow-hidden rounded-window bg-sheet shadow-float [--page:var(--sheet)] lg:[--shell-sheet-tools-room:54px]";

// Match the top inset of LumenTop's off-reader call key. The wider touch target
// grows around the same horizontal centre. At lg the shelf reserves the tool's
// 10px inset and maximum 44px height on its own.
export const SHEET_SIDEBAR_TOGGLE_CLASS =
  "absolute left-[12px] top-[10px] z-10 text-muted-foreground coarse:left-2 max-lg:hidden";

// The Update pill (common/UpdateEntry.tsx) at the sheet's top right, on the
// same centre line as the toggle and the call key, 8px left of the key. The
// key is a capsule of one (base/chrome.ts): 38px on a fine pointer (a 32px
// control, its padding and edge), 44px on a coarse one, where the 36px pill
// moves down 4px to stay level with its centre.
export const SHEET_UPDATE_CLASS = "absolute top-[10px] z-10 coarse:top-[14px]";
export const SHEET_UPDATE_ALONE = "right-[12px]";
export const SHEET_UPDATE_BESIDE_CALL = "right-[58px] coarse:right-[64px]";
