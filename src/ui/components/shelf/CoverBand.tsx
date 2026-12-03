// The covers on a card: one book filling the box, or up to four laid into it
// as cells (topic-shelf.ts). The box is the card — it runs to both edges, has
// no padding and no fill of its own — and it is the same shape on every card
// on the page, so a row of cards has one top and one bottom.
//
// A cover fills its cell and what does not fit is cropped from the bottom
// (`object-top`): a title and an author are in the upper half of a cover. Each
// cell answers for itself, so one slow book does not hold the others in their
// loading state.

import { COVER_BOX } from "./cardStyles";
import type { FileRef } from "../../../platform/app/topics";
import { displayFileTitle } from "./file-title";
import {
  COVER_ASPECT,
  coverGridTemplate,
  placeholderTone,
  tileStyle,
  type CoverTile,
} from "./topic-shelf";
import { useBookAuthor, useCovers } from "./useCovers";

// The cover a book with no cover gets: set like a plain cloth binding, the
// title in the display face at the top, the author at the foot over a short
// rule. Its ground is a soft wash of one of the palette's earth tones (the
// prep rails' five, styles.css) mixed into the card, picked by the file's name
// (topic-shelf.ts placeholderTone); the rule is the tone itself. Sizes are in
// container units so the same cover reads in a 2x2 cell and on a book card.
const PLACEHOLDER_TONE: readonly { ground: string; rule: string }[] = [
  { ground: "bg-[color-mix(in_srgb,var(--rail-3)_16%,var(--card))]", rule: "bg-[var(--rail-3)]" },
  { ground: "bg-[color-mix(in_srgb,var(--rail-4)_14%,var(--card))]", rule: "bg-[var(--rail-4)]" },
  { ground: "bg-[color-mix(in_srgb,var(--rail-1)_16%,var(--card))]", rule: "bg-[var(--rail-1)]" },
  { ground: "bg-[color-mix(in_srgb,var(--rail-5)_14%,var(--card))]", rule: "bg-[var(--rail-5)]" },
  { ground: "bg-[color-mix(in_srgb,var(--rail-2)_12%,var(--card))]", rule: "bg-[var(--rail-2)]" },
];

function PlaceholderCover({ file }: { file: FileRef }) {
  const author = useBookAuthor(file);
  const tone = PLACEHOLDER_TONE[placeholderTone(file.name)];
  return (
    <span className="@container block h-full w-full">
      <span
        className={`flex h-full w-full flex-col justify-between overflow-hidden p-[10cqi] ${tone.ground}`}
      >
        <span className="line-clamp-5 font-display text-[clamp(10px,12cqi,24px)] leading-[1.15] font-semibold break-words text-foreground">
          {displayFileTitle(file.name)}
        </span>
        <span className="block">
          <span className={`mb-[5cqi] block h-px w-[22%] ${tone.rule}`} />
          {author && (
            <span className="block truncate text-[clamp(8px,7cqi,13px)] leading-tight text-muted-foreground">
              {author}
            </span>
          )}
        </span>
      </span>
    </span>
  );
}

// `revision` is passed through to useCovers: a host that has just put a book on
// the device bumps it and the band asks for that cover again. `fallback` is an
// image for a book that turns out to have no cover, in place of the set cover: a
// topic volume, whose cover the home draws from what its card knows.
export default function CoverBand({
  tiles,
  revision = 0,
  fallback = null,
}: {
  tiles: CoverTile[];
  revision?: number;
  fallback?: string | null;
}) {
  const { covers, markFailed } = useCovers(
    tiles.map((t) => t.file),
    revision,
  );
  const template = coverGridTemplate(tiles.length);

  if (tiles.length === 0) {
    // A topic with no files still gets a book-shaped space, so the card reads
    // as a shelf waiting for something rather than as a broken one. Outlined
    // rather than filled: a grey fill is what a cover on its way looks like.
    return (
      <span
        className="block w-full border border-dashed border-border bg-background"
        style={{ aspectRatio: COVER_ASPECT }}
      />
    );
  }

  return (
    // The seams between cells are the grid's 1px gap with the box's own colour
    // showing through, so no cell needs a border and the outer edges stay flush
    // with the card.
    <span
      className={COVER_BOX}
      style={{
        aspectRatio: COVER_ASPECT,
        gridTemplateColumns: template.columns,
        gridTemplateRows: template.rows,
      }}
    >
      {tiles.map((tile) => {
        const path = tile.file.path;
        const url = covers[path] === null && fallback ? fallback : covers[path];
        return (
          <span key={path} className="relative block overflow-hidden" style={tileStyle(tile)}>
            {url === undefined ? (
              <span className="block h-full w-full animate-pulse bg-muted" />
            ) : url === null ? (
              <PlaceholderCover file={tile.file} />
            ) : (
              <img
                src={url}
                alt=""
                className="block h-full w-full object-cover object-top"
                // A URL that will not decode is the same as no cover.
                onError={() => markFailed(path)}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}
