// The chrome both library grids wear: the topics shelf and the books inside one
// topic are the same card with a different label under it, and these strings are
// where that sameness lives.
//
// The card is the cover. No padding around it, no fill behind it and no frame
// on it — the artwork runs to all four edges of the card and the shadow is what
// separates one book from the next. Everything else is the strip of text under
// it, which is as tall as two lines of type and no taller.

// The card's surface, still. Every card on every shelf is this.
export const SHELF_CARD =
  "group block w-full cursor-pointer overflow-hidden rounded-xl border border-border-soft bg-card p-0 text-left shadow-raised";

// The card as something to press. A pointer over it deepens its border and
// shadow and nothing moves (docs/ui/1023: hover never animates a card); under a
// press it sinks (press-spring) and springs back.
export const LIBRARY_CARD =
  `${SHELF_CARD} transition-spring press-spring ` +
  "can-hover:hover:border-border can-hover:hover:shadow-raised-hover";

// The card under a hold (phone/HoldMenu.tsx HOLDABLE). The hold brings its own
// transition and its own pressing and held scales; a spring here would set the
// same properties and the winner would be whichever rule Tailwind emitted last.
export const HOLD_CARD = `${SHELF_CARD} active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100`;

// The <li> each card sits in: it rises into place with its neighbours, one
// stagger step after the one before it (spread staggerStyle(i) on it). The
// animation fills backwards only, so nothing is left transformed once it lands.
export const GRID_ITEM = "relative min-w-0 animate-rise";

// Animate the visible face while the button keeps its full hit area.
export const TOPIC_CARD_TRIGGER = "topic-card-trigger block w-full cursor-pointer p-0 text-left";
export const TOPIC_CARD_FACE = "topic-card-face pointer-events-none block overflow-hidden bg-page";

// The covers: one grid cell each, with a 1px gap that shows the box's own
// colour as a seam. The shape is fixed (topic-shelf.ts) and set at the call
// site, because it is what makes every card on the page the same size.
export const COVER_BOX = "grid w-full gap-px border-b border-border-subtle bg-border";

// The label under the cover. Fixed height, so a card is a fixed size whatever
// its title and whatever the line under it says — two lines of type at their
// own leading, and 8px above and below. The right padding is the menu's room:
// its button overlaps this row, and a long title must not run under it.
// The title is the display face, as on a book's card, so a topic and a book
// read as the same object: 8 + 18 + 2 + 16 + 10.
export const CARD_LABEL = "block h-[54px] overflow-hidden px-2.5 pt-2 pb-2.5 pr-9";
export const CARD_TITLE = "block truncate font-display text-body leading-[18px] font-medium text-foreground";
export const CARD_META = "mt-0.5 block truncate text-ui leading-[16px] text-muted-foreground";

// A book's label, which says three things where a topic's says two: the title in
// the display face, the author off the PDF's own metadata, and how far in the
// reader is. Its height is fixed the same way and by the same arithmetic — 8 +
// 18 + 2 + 16 + 4 + 14 + 6 + 2 + 10 — so a book with no author is exactly as
// tall as one with a long one.
export const BOOK_LABEL = "block h-[80px] overflow-hidden px-2.5 pt-2 pb-2.5 pr-9";
export const BOOK_TITLE = "block truncate font-display text-body leading-[18px] font-medium text-foreground";
export const BOOK_AUTHOR =
  "mt-0.5 block h-4 truncate text-ui leading-[16px] text-muted-foreground";
export const BOOK_READ = "mt-1 block truncate text-caption leading-[14px] text-faint-foreground";
// The same bottom line when it holds a mark beside the text (the phone's Lesson
// mark, the home's New badge), so it is a row. Spelled out rather than appended
// to BOOK_READ: the two would set `display` twice and which one won would be
// Tailwind's emission order (docs/pitfall/78).
export const BOOK_READ_ROW =
  "mt-1 flex items-center gap-1.5 overflow-hidden text-caption leading-[14px] whitespace-nowrap text-faint-foreground";

// The pill on a book nobody has opened yet (the info shelf, the phone home).
export const NEW_BADGE =
  "flex-none rounded-full bg-primary px-2 text-[10px] leading-[14px] font-semibold tracking-[0.06em] text-primary-foreground uppercase";

// A section's name over a grid of covers: the info shelf's Issues and Topic
// volumes, the phone home's Intel and Library.
export const SECTION_LABEL = "mt-0 mb-3 text-caption font-medium tracking-[0.08em] text-faint-foreground uppercase";

// How far in, on the bottom edge of the label. The track is always drawn, so an
// unopened book is a card with an empty line rather than a shorter card.
export const BOOK_PROGRESS = "relative mt-1.5 block h-[3px] overflow-hidden rounded-full bg-muted-strong";
export const BOOK_PROGRESS_FILL =
  "absolute top-0 left-0 block h-full rounded-full bg-accent-line transition-[width] duration-base ease-standard motion-reduce:transition-none";
// The same bar at the size of a hero card (Today's Continue reading), where it
// runs the width of the text column rather than of a label strip.
export const BOOK_PROGRESS_LG = "relative block h-1.5 overflow-hidden rounded-full bg-muted-strong";
// The same bar laid along the bottom edge of a cover, for a card whose label
// strip has no room for it (the phone home's book to continue).
export const COVER_PROGRESS = "pointer-events-none absolute inset-x-0 bottom-0 block h-[3px] overflow-hidden bg-muted-strong/90";

// A word on glass in a cover's top corner: the phone home's Continue. The
// cloud badge on the phone shelf is the same glass.
export const COVER_CHIP =
  "pointer-events-none absolute top-2 left-2 rounded-full border border-glass-border bg-glass px-2 text-meta leading-5 font-medium tabular-nums text-foreground shadow-raised backdrop-blur-sm";

// A card that makes something instead of opening it: the "+" at the end of a
// grid. It takes a column and stretches to the row's height (the grid stretches
// its items), so it lines up with the cards beside it, and its ring and word
// sit at the centre of the whole tile — there is no label strip under it. At
// rest it is only a ring and a word: no fill and no frame. One hover, on the
// tile: the frame comes up dashed and the word darkens; the ring stays as it is.
// On touch the ring's outline already says it is a control. The topic shelf's
// one wears the topic card's face instead (ADD_TOPIC_CARD_FACE; styles.css
// "topic card motion"), whose one hover is the face's accent outline.
export const ADD_CARD_ITEM = "flex";
const ADD_CARD_BASE = "flex w-full flex-1 flex-col border-2 border-dashed bg-page";
export const ADD_CARD =
  "group flex w-full flex-1 cursor-pointer rounded-xl border border-dashed border-transparent bg-transparent p-0 text-muted-foreground " +
  "transition-spring press-spring can-hover:hover:border-border can-hover:hover:bg-muted-faint can-hover:hover:text-foreground";
export const ADD_TOPIC_CARD_TRIGGER = "group flex flex-1 text-center";
export const ADD_TOPIC_CARD_FACE = `${ADD_CARD_BASE} topic-card-face add-topic-card-face pointer-events-none`;
// Its inside: the whole tile, with the ring and the word at its centre. The
// minimum is for a tile alone on its row, where nothing stretches it.
export const ADD_CARD_BOX = "flex min-h-48 w-full flex-1 flex-col items-center justify-center gap-2";
export const ADD_CARD_RING =
  "flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-border bg-card/60 text-current";
export const ADD_CARD_LABEL = "text-ui font-medium";

// The grid. Every card is the same size — one cover shape and one label height —
// so rows line up without anything being stretched to fit. The column count is
// at the call site: TOPIC_GRID_COLUMNS_CLASS (topic-shelf.ts) on Topics and a
// topic, SHELF_FILL_COLUMNS on Today, two across on the phone.
export const LIBRARY_GRID = "grid list-none m-0 p-0 gap-x-4 gap-y-6";

// Columns for a shelf that is one row of whatever there is (Today): as many
// 168px-or-wider columns as the page has room for, each stretched an equal
// share of what is left. The cards keep a cover's width at every page width
// instead of the column count deciding it, and the row runs edge to edge.
export const SHELF_FILL_COLUMNS = "grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]";

// The page's own button beside its title (base/PageScaffold.tsx actions) is a
// soft capsule (Button variant="soft" size="capsule") and never shrinks under a
// long title beside it.
export const HEADER_ACTION = "flex-none";

// The documents that are rows instead of cards: an article has no cover, so a
// grid of blank tiles would say less than a line of text (docs/67). Both lists in
// a topic's Materials section wear these — the topic's own articles and the older
// keeps under them — and the phone's shelf. The rows are ListRows of the
// comfortable density (ui/list-row.tsx) in a ListRowGroup, which draws the
// hairlines; these strings are the card around them and the row's frame.
//
// min-w-0 on the name: without it a flex item cannot shrink below its content,
// and a long title pushes the row past the container into a horizontal scroll.
export const ROW_LIST = "overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised";
export const ROW = "flex items-center gap-2 pr-2";
export const ROW_NAME = "flex-1 items-baseline gap-2.5";
