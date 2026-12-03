// The shelf, minus React: how wide the grid is at a given viewport, the order
// the cards come in, which covers a card shows, and the labels under them. None
// of it depends on the DOM, so the phone form factor can render the same shelf
// differently without re-deriving any of it (CLAUDE.md).
//
// Both library screens use this: a topic card shows the book it was last read
// against with the others as page edges beside it, a file card shows its own
// book, and the numbers come from here either way.

import { sortedFiles, type FileRef, type Topic } from "../../../platform/app/topics";
import { t } from "../../../i18n";

// The shelf grid's columns, on every library page (home, topics, one topic).
// Sized from the column the grid sits in, not the viewport: the sidebar takes a
// different share of the window on each device, so a viewport breakpoint gives
// a landscape iPad more columns of smaller covers than a portrait one. A cover
// is at least 200px wide, which is three across the page column on an iPad
// either way round; the second bound keeps two across on a window too narrow
// for that. Literal, because Tailwind finds classes by reading source text.
export const SHELF_GRID_COLUMNS =
  "grid-cols-[repeat(auto-fill,minmax(min(200px,calc(50%_-_8px)),1fr))]";

// Newest topic first, the order listTopics already returns them in, restated
// here so the screen does not depend on who loaded the list. Name breaks a tie
// (two topics created in the same millisecond by an import).
// A topic is a question, so the placeholder is one and so is the empty state's
// sentence. The desk's name dialog and the phone's sheet both say these.
export const NEW_TOPIC_PLACEHOLDER = "e.g. what makes JITs fast";
export const NEW_TOPIC_BLURB = "A topic is one question and the books you read against it.";

export function shelfOrder(topics: Topic[]): Topic[] {
  return [...topics].sort((a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name));
}

// How many books a topic card shows at once. Four is what a 2x2 of legible
// covers holds; the label says how many the topic actually has.
export const MAX_COVERS = 4;

// The shape of every cover box on both screens, width over height. One number
// for the whole page, not each book's own shape: cards of different heights in
// one row are a saw edge, and a shelf of books that do not line up is worse than
// a book cropped by a few percent. 3:4 sits just below a US Letter page (0.77)
// and just above a trade paperback (0.66), so most covers lose very little.
//
// What is cropped is the bottom (`object-top` at the call site): a title and an
// author are in the upper half of a cover, and a landscape first page — a slide
// deck — loses a lot, which is the price of the row lining up.
export const COVER_ASPECT = 3 / 4;

// The cover box is split into cells and every cell holds a whole cover. A
// spine showing a few percent of its edge said only "there are more"; four
// covers you can recognise say which books they are, and that is the same
// glance. The layouts leave no empty cell — a 2x2 with a hole in it reads as
// unfinished — so three books are a tall cover beside two half ones.
//
// Cells are grid placements rather than percentages: the browser divides the
// box, and the 1px seams between cells come from the grid's own gap.
export interface CoverTile {
  file: FileRef;
  // 1-based, in the CSS grid sense.
  column: number;
  row: number;
  columnSpan: number;
  rowSpan: number;
}

// The grid a given number of covers is laid into, as CSS track lists.
export function coverGridTemplate(count: number): { columns: string; rows: string } {
  if (count <= 1) return { columns: "1fr", rows: "1fr" };
  if (count === 2) return { columns: "1fr 1fr", rows: "1fr" };
  return { columns: "1fr 1fr", rows: "1fr 1fr" };
}

// Where each cover goes, most recently read first: the biggest cell, then left
// to right and top to bottom.
const LAYOUTS: Record<number, Array<Omit<CoverTile, "file">>> = {
  1: [{ column: 1, row: 1, columnSpan: 1, rowSpan: 1 }],
  2: [
    { column: 1, row: 1, columnSpan: 1, rowSpan: 1 },
    { column: 2, row: 1, columnSpan: 1, rowSpan: 1 },
  ],
  3: [
    { column: 1, row: 1, columnSpan: 1, rowSpan: 2 },
    { column: 2, row: 1, columnSpan: 1, rowSpan: 1 },
    { column: 2, row: 2, columnSpan: 1, rowSpan: 1 },
  ],
  4: [
    { column: 1, row: 1, columnSpan: 1, rowSpan: 1 },
    { column: 2, row: 1, columnSpan: 1, rowSpan: 1 },
    { column: 1, row: 2, columnSpan: 1, rowSpan: 1 },
    { column: 2, row: 2, columnSpan: 1, rowSpan: 1 },
  ],
};

export function coverTiles(topic: Topic): CoverTile[] {
  // Most recently read first: the card shows what the topic is currently
  // about, not what was added to it first.
  return tile(sortedFiles(topic).slice(0, MAX_COVERS));
}

// A screen that shows one book per card: the same cover, filling the box.
export function singleCoverTile(file: FileRef): CoverTile[] {
  return tile([file]);
}

function tile(files: FileRef[]): CoverTile[] {
  const layout = LAYOUTS[files.length];
  if (!layout) return [];
  return files.map((file, i) => ({ file, ...layout[i] }));
}

// One tile's placement, as inline style.
export function tileStyle(tile: CoverTile): { gridColumn: string; gridRow: string } {
  return {
    gridColumn: `${tile.column} / span ${tile.columnSpan}`,
    gridRow: `${tile.row} / span ${tile.rowSpan}`,
  };
}

export function fileCountLabel(count: number): string {
  if (count === 0) return t("library.shelf.noFiles");
  return t("library.count.files", { count });
}

// How many tones a cover with no image can be set in (CoverBand.tsx).
export const PLACEHOLDER_TONES = 5;

// Which tone a cover with no image is set in: the same book always gets the
// same one, so it is recognisable from one visit to the next, and neighbours on
// a shelf usually differ.
export function placeholderTone(fileName: string): number {
  // FNV-1a, then murmur3's finaliser so the low bits the modulo reads are
  // mixed: names that differ in one letter ("Vol 1", "Vol 2") land apart.
  let h = 0x811c9dc5;
  for (const ch of fileName) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % PLACEHOLDER_TONES;
}

// The line under "Topics": how many questions are on the shelf and how many
// books stand behind them. Books are counted once however many topics they are
// filed under — the shelf is a shelf, not a sum of shelves — by book id where
// there is one and by path for a file that has never been opened.
export function shelfHeaderLine(topics: Topic[]): string {
  const books = new Set<string>();
  for (const topic of topics) {
    for (const file of topic.files) books.add(file.hash ?? file.path);
  }
  return `${t("library.count.topics", { count: topics.length })} · ${t("library.count.books", { count: books.size })}`;
}
