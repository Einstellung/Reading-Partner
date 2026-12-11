// The covers on a card: one book filling the box, or up to four laid into it
// as cells (topic-shelf.ts). The box is the card — it runs to both edges, has
// no padding and no fill of its own — and it is the same shape on every card
// on the page, so a row of cards has one top and one bottom.
//
// A cover fills its cell and what does not fit is cropped from the bottom
// (`object-top`): a title and an author are in the upper half of a cover. Each
// cell answers for itself, so one slow book does not hold the others in their
// loading state.

import type { CSSProperties } from "react";
import { COVER_BOX } from "./cardStyles";
import type { FileRef } from "../../../platform/app/topics";
import { displayFileTitle } from "./file-title";
import { cn } from "../lib/utils";
import { COVER_ASPECT, coverGridTemplate, tileStyle, type CoverTile } from "./topic-shelf";
import { cardTints, cardTitleFitCqi, coverTitleLang, coverTitleLines, type CoverTint, type CoverTitlePlace } from "./typeset-cover";
import { bindingToneClass, coverBinding } from "./cover-art";
import { useCovers } from "./useCovers";

// The cover a book with no cover image gets (typeset-cover.ts): a soft tint, a
// hairline rule near the top and the title in the display face at regular
// weight. Sizes are in container units, so the same cover reads in a quarter
// cell of a topic card and as Today's hero. The title is clamped to the lines
// its cell has room for, so a long one ends in an ellipsis rather than off the
// edge.
const TINT: Record<CoverTint, string> = {
  sage: "bg-cover-sage text-cover-sage-ink",
  cream: "bg-cover-cream text-cover-cream-ink",
  slate: "bg-cover-slate text-cover-slate-ink",
  lilac: "bg-cover-lilac text-cover-lilac-ink",
  forest: "bg-cover-forest text-cover-forest-ink",
};

function TypesetCover({
  file,
  tint,
  place,
  lines,
  fit,
}: {
  file: FileRef;
  tint: CoverTint;
  place: CoverTitlePlace;
  lines: 4 | 5;
  fit: number | undefined;
}) {
  const title = displayFileTitle(file.name);
  return (
    <span className="@container block h-full w-full">
      <span
        className={cn(
          "flex h-full w-full flex-col overflow-hidden pt-[12cqi] pr-[calc(11cqi-4px)] pb-[11cqi] pl-[11cqi] text-left",
          TINT[tint],
        )}
      >
        {/* The rule keeps an even inset; the title may run 4px past its end,
            which is a long word's room in a quarter cell on the phone. */}
        <span className="mr-1 block h-px flex-none bg-current opacity-30" />
        <span
          lang={coverTitleLang(title)}
          style={fit === undefined ? undefined : ({ "--cover-title-fit": `${fit}cqi` } as CSSProperties)}
          className={cn(
            "block font-display text-[min(clamp(11px,calc(8px+5.5cqi),21px),var(--cover-title-fit,100cqi))] leading-[1.18] font-normal hyphens-auto [overflow-wrap:anywhere]",
            place === "foot" ? "mt-auto" : "mt-[0.6em]",
            lines === 5 ? "line-clamp-5" : "line-clamp-4",
          )}
        >
          {title}
        </span>
      </span>
    </span>
  );
}

// The flat surface of a binding tone for a book with no cover, for a host that
// wants a tone without the set cover (shelf/cover-art.ts).
export function placeholderToneClass(name: string): string {
  return bindingToneClass(coverBinding(name));
}

// What every cover in a cell wears, image or set in type: it arrives with a fade
// from a hair larger. It does not move under a hovering pointer (docs/ui/1023).
const COVER_ART = "block h-full w-full animate-cover-in";

// `revision` is passed through to useCovers: a host that has just put a book on
// the device bumps it and the band asks for that cover again. `fallback` is an
// image for a book that turns out to have no cover, in place of the set cover: a
// topic volume, whose cover the home draws from what its card knows.
export default function CoverBand({
  tiles,
  revision = 0,
  fallback = null,
  titlePlace = "head",
  aspect = COVER_ASPECT,
}: {
  tiles: CoverTile[];
  revision?: number;
  fallback?: string | null;
  titlePlace?: CoverTitlePlace;
  aspect?: number;
}) {
  const { covers, markFailed } = useCovers(
    tiles.map((t) => t.file),
    revision,
  );
  const template = coverGridTemplate(tiles.length);
  const tints = cardTints(tiles.map((t) => t.file));
  const fit = cardTitleFitCqi(tiles.map((t) => displayFileTitle(t.file.name)));

  if (tiles.length === 0) {
    // A topic with no files still gets a book-shaped space, so the card reads
    // as a shelf waiting for something rather than as a broken one. Outlined
    // rather than filled: a grey fill is what a cover on its way looks like.
    return (
      <span
        className="block w-full border border-dashed border-border bg-page"
        style={{ aspectRatio: aspect }}
      />
    );
  }

  return (
    // The seams between cells are the grid's 1px gap with the box's own colour
    // showing through, so no cell needs a border and the outer edges stay flush
    // with the card.
    <span
      className={COVER_BOX}
      data-cover-count={tiles.length}
      style={{
        aspectRatio: aspect,
        gridTemplateColumns: template.columns,
        gridTemplateRows: template.rows,
      }}
    >
      {tiles.map((tile, i) => {
        const path = tile.file.path;
        const url = covers[path] === null && fallback ? fallback : covers[path];
        return (
          // data-cover-path: which book this is, so opening it can fly the
          // cover to the page and back (reader/book-flight/flight.ts).
          <span
            key={path}
            data-cover-path={path}
            className="relative block h-full w-full min-h-0 min-w-0 overflow-hidden"
            data-cover-column={tile.column}
            data-cover-row={tile.row}
            style={tileStyle(tile)}
          >
            {url === undefined ? (
              <span className="block h-full w-full animate-pulse motion-reduce:animate-none bg-muted" />
            ) : url === null ? (
              <span className={COVER_ART}>
                <TypesetCover
                  file={tile.file}
                  tint={tints[i]}
                  place={titlePlace}
                  lines={coverTitleLines(tile, tiles.length)}
                  fit={fit}
                />
              </span>
            ) : (
              <img
                src={url}
                alt=""
                className={`${COVER_ART} object-cover object-top`}
                // A URL that will not decode is the same as no cover.
                onError={() => markFailed(path)}
              />
            )}
            {url !== undefined && (
              <>
                <span
                  aria-hidden="true"
                  data-cover-spine=""
                  className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/15 via-white/10 to-transparent"
                />
                <span
                  aria-hidden="true"
                  data-cover-hairline=""
                  className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-foreground/10"
                />
              </>
            )}
          </span>
        );
      })}
    </span>
  );
}
