// The chrome both library grids wear: the topics shelf and the books inside one
// topic are the same card with a different label under it, and these strings are
// where that sameness lives.
//
// The card is the cover. No padding around it, no fill behind it and no frame
// on it — the artwork runs to all four edges of the card and the shadow is what
// separates one book from the next. Everything else is the strip of text under
// it, which is as tall as two lines of type and no taller.

export const LIBRARY_CARD =
  "block w-full cursor-pointer overflow-hidden rounded-lg bg-page p-0 text-left " +
  "shadow-[0_1px_4px_rgba(0,0,0,0.14)] can-hover:hover:shadow-[0_2px_10px_rgba(0,0,0,0.20)]";

// Animate the visible face while the button keeps its full hit area.
export const TOPIC_CARD_TRIGGER = "topic-card-trigger block w-full cursor-pointer p-0 text-left";
export const TOPIC_CARD_FACE = "topic-card-face pointer-events-none block overflow-hidden bg-page";

// The covers: one grid cell each, with a 1px gap that shows the box's own
// colour as a seam. The shape is fixed (topic-shelf.ts) and set at the call
// site, because it is what makes every card on the page the same size.
//
// The hairline round the outside is the same line as the seams, and it is what
// a white first page needs: a scanned page on a white card with nothing round
// it reads as an empty cell rather than as a book.
export const COVER_BOX = "grid w-full gap-px border border-border bg-border";

// The label under the cover. Fixed height, so a card is a fixed size whatever
// its title and whatever the line under it says — two lines of type at their
// own leading, and 8px above and below. The right padding is the menu's room:
// its button overlaps this row, and a long title must not run under it.
export const CARD_LABEL = "block h-[50px] overflow-hidden px-2.5 py-2 pr-9";
export const CARD_TITLE = "block truncate text-[13px] leading-[18px] font-medium text-foreground";
export const CARD_META = "mt-0.5 block truncate text-[11px] leading-[14px] text-muted-foreground";

// A book's label, which says three things where a topic's says two: the title in
// the display face, the author off the PDF's own metadata, and how far in the
// reader is. Its height is fixed the same way and by the same arithmetic — 8 +
// 18 + 2 + 16 + 4 + 14 + 6 + 2 + 10 — so a book with no author is exactly as
// tall as one with a long one.
export const BOOK_LABEL = "block h-[80px] overflow-hidden px-2.5 pt-2 pb-2.5 pr-9";
export const BOOK_TITLE = "block truncate font-display text-[15px] leading-[18px] font-medium text-foreground";
export const BOOK_AUTHOR =
  "mt-0.5 block h-4 truncate text-[13px] leading-[16px] text-muted-foreground";
export const BOOK_READ = "mt-1 block truncate text-[12px] leading-[14px] text-faint-foreground";
// The same bottom line when it holds a mark beside the text (the phone's Lesson
// mark, the home's New badge), so it is a row. Spelled out rather than appended
// to BOOK_READ: the two would set `display` twice and which one won would be
// Tailwind's emission order (docs/pitfall/78).
export const BOOK_READ_ROW =
  "mt-1 flex items-center gap-1.5 overflow-hidden text-[12px] leading-[14px] whitespace-nowrap text-faint-foreground";

// The pill on a book nobody has opened yet (the info shelf, the phone home).
export const NEW_BADGE =
  "flex-none rounded-full bg-primary px-2 text-[10px] leading-[14px] font-semibold tracking-[0.06em] text-primary-foreground uppercase";

// A section's name over a grid of covers: the info shelf's Issues and Topic
// volumes, the phone home's Intel and Library.
export const SECTION_LABEL = "mt-0 mb-3 text-[12px] font-medium tracking-[0.08em] text-faint-foreground uppercase";

// How far in, on the bottom edge of the label. The track is always drawn, so an
// unopened book is a card with an empty line rather than a shorter card.
export const BOOK_PROGRESS = "relative mt-1.5 block h-[2px] bg-border";
export const BOOK_PROGRESS_FILL = "absolute top-0 left-0 block h-full bg-accent-line";

// A card that makes something instead of opening it: the "+" tile at the end of
// a grid. It is built from the same two pieces as a card — a box of the cover's
// shape and a label strip — so it is exactly the size of the cards beside it
// whether it shares their row or sits on one of its own.
const ADD_CARD_BASE = "flex w-full flex-col border-2 border-dashed bg-page";
export const ADD_CARD =
  `${ADD_CARD_BASE} cursor-pointer rounded-lg border-border text-muted-foreground ` +
  "can-hover:hover:border-accent-line can-hover:hover:text-accent-line";
export const ADD_TOPIC_CARD_FACE = `${ADD_CARD_BASE} topic-card-face add-topic-card-face pointer-events-none`;
export const ADD_CARD_BOX = "flex w-full aspect-[3/4] flex-col items-center justify-center gap-2";

// The grid. Every card is the same size — one cover shape and one label height —
// so rows line up without anything being stretched to fit. The column count is
// at the call site: SHELF_GRID_COLUMNS (topic-shelf.ts) beside the sidebar,
// two across on the phone.
export const LIBRARY_GRID = "grid list-none m-0 p-0 gap-x-4 gap-y-6";

// The column every page beside the sidebar is set in: home, the topics, one
// topic. One width and one pair of side margins, so the page's left edge and
// its axis do not move from one page to the next: 32px sides on a portrait
// tablet, 40px on a landscape one, 800px of content at most.
export const PAGE_COLUMN = "mx-auto w-full max-w-[880px] px-8 lg:px-10";

// The page a grid sits on.
export const LIBRARY_PAGE = `${PAGE_COLUMN} pt-8 pb-safe-10`;

// The header of a library page (docs/53): an eyebrow, the page's name in the
// display face, one line of counts, and at the right the one thing the page
// makes. Here rather than in LibraryScreen because both screens wear it.
export const PAGE_HEADER = "flex items-end gap-4";
export const PAGE_HEADER_TEXT = "min-w-0 flex-1";
export const PAGE_EYEBROW =
  "block text-[11px] font-medium tracking-[0.14em] uppercase text-faint-foreground";
// The same size home's title is set in.
export const PAGE_TITLE = "mx-0 mt-1 mb-0 font-display text-[26px] leading-tight font-semibold text-foreground";
export const PAGE_SUB = "mx-0 mt-1.5 mb-0 text-[13px] text-muted-foreground";
// The header's own button is a soft capsule (Button variant="soft"
// size="capsule") and never shrinks under a long title beside it.
export const HEADER_ACTION = "flex-none";

// A page's own sections as a row of tabs under its header (one topic's four,
// settings' four): an underline on the column's rule, no fill, so nothing
// moves when the active one changes. h-11 is the 44px touch target. The row
// sits in PAGE_TAB_RULE and overlaps it by a pixel so the underline replaces
// the rule rather than sitting on it.
export const PAGE_TAB_RULE = "border-b border-border-subtle";
export const PAGE_TAB_ROW = "-mb-px flex gap-0.5 overflow-x-auto";
export const PAGE_TAB =
  "h-11 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-3 text-[14px] " +
  "font-medium text-muted-foreground";
export const PAGE_TAB_ACTIVE = "border-accent-line text-foreground";

// The documents that are rows instead of cards: an article has no cover, so a
// grid of blank tiles would say less than a line of text (docs/67). Both lists in
// a topic's Materials section wear these — the topic's own articles and the older
// keeps under them.
//
// min-w-0 on the name: without it a flex item cannot shrink below its content,
// and a long title pushes the row past the container into a horizontal scroll.
export const ROW_LIST = "list-none m-0 p-0 flex flex-col gap-1.5";
export const ROW = "flex items-center gap-2 border border-border rounded-lg py-1 pl-1 pr-1.5";
export const ROW_NAME =
  "min-w-0 flex-1 flex items-baseline gap-2.5 text-left px-2.5 py-2 border-0 bg-transparent cursor-pointer text-[15px] rounded-md can-hover:hover:bg-muted";
