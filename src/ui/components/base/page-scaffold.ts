// The skeleton every top-level page wears (docs/ui/1023-栅格与节奏.md), minus
// React: which band holds what, and the classes each band takes.
//
//   header   the title block and the page's actions. Never scrolls.
//   nav      the page's sections, when it has some. From `lg` up a column of
//            rows at the column's left edge that stands still beside the
//            content; below `lg` a row of chips under the title, in the
//            non-scrolling part of the page. One element in both shapes, so a
//            tab list keeps one set of triggers.
//   content  the only scroller (or, for a section that scrolls inside itself,
//            a column that fills what is left and does not scroll).
//
// The nav never relies on `position: sticky`: it is outside the scroller in
// both shapes, so it cannot move before it sticks.

import { PAGE_BOTTOM, PAGE_FRAME, PAGE_HEAD_GAP, PAGE_TOP } from "./page-layout";

export interface PageScaffoldShape {
  /** The page has a section nav. */
  nav: boolean;
  /** The content scrolls (false: it fills the rest and scrolls inside itself). */
  scroll: boolean;
  /** The header band shows (false: the title is for screen readers only and
   *  the content starts at the page's top, as on Today). Defaults to true. */
  head?: boolean;
}

export interface PageScaffoldClasses {
  root: string;
  header: string;
  body: string;
  navBand: string;
  navFrame: string;
  content: string;
  frame: string;
  column: string;
  // Inside the column: where the page's own measure (a max width, an
  // entrance) goes, so it never shares an element with the nav's room.
  measure: string;
}

// The nav's list, whatever element carries it (a <nav> of buttons, a Radix
// tab list): chips in a soft well below `lg`, a column of rows from `lg` up.
export const PAGE_NAV_LIST =
  "flex w-full flex-none flex-row items-center justify-start gap-1 overflow-x-auto rounded-xl bg-muted/70 p-1 " +
  "lg:w-page-nav lg:flex-col lg:items-stretch lg:gap-rows lg:overflow-visible lg:rounded-none lg:bg-transparent lg:p-0";

export function pageScaffoldClasses(shape: PageScaffoldShape): PageScaffoldClasses {
  // Without a header the page's top margin moves onto the scrolling column.
  const top = shape.head === false ? ` ${PAGE_TOP}` : "";
  return {
    root: "absolute inset-0 flex min-h-0 flex-col bg-page",
    header: `flex-none ${PAGE_FRAME} ${PAGE_TOP} ${PAGE_HEAD_GAP}`,
    body: "relative flex min-h-0 flex-1 flex-col",
    // Below lg the band is in the flow, between the header and the scroller;
    // from lg it lies over the body's top-left, out of the scroller, and lets
    // clicks through everywhere but the nav itself.
    navBand: "flex-none pb-4 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:top-0 lg:pb-0",
    navFrame: `${PAGE_FRAME} lg:[&>*]:pointer-events-auto`,
    content: shape.scroll
      ? "min-h-0 flex-1 overflow-y-auto overscroll-contain"
      : "flex min-h-0 flex-1 flex-col overflow-hidden",
    // The page column inside the content, and in it the content's own column,
    // which stands right of the nav from lg.
    frame: shape.scroll ? `${PAGE_FRAME}${top} ${PAGE_BOTTOM}` : `${PAGE_FRAME}${top} flex min-h-0 flex-1 flex-col pb-safe-6`,
    column: [
      "min-w-0",
      shape.scroll ? "" : "flex min-h-0 flex-1 flex-col",
      shape.nav ? "lg:pl-page-nav-room" : "",
    ]
      .filter(Boolean)
      .join(" "),
    measure: shape.scroll ? "min-w-0" : "flex min-h-0 min-w-0 flex-1 flex-col",
  };
}
