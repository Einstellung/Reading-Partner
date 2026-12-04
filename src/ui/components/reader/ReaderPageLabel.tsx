// The page number at the bottom centre of the reading view (iPad and desktop),
// the quiet line the phone reader draws in the same place. Unlike the phone's,
// it sits on a solid chip of the paper tone, so where it falls on body text the
// text under it is covered rather than read through; and it only shows while
// the reader moves through the book, fading out after (page-label-flash.ts).

import { useEffect, useRef, useState } from "react";
import { useT } from "../../../i18n";
import type { ViewStats } from "../../../platform/app/reader-contract";
import { cn } from "../lib/utils";
import { readerPageText } from "./reader-page-text";
import { createPageLabelFlash, type PageLabelFlash } from "./page-label-flash";

export default function ReaderPageLabel({ stats }: { stats: ViewStats | null }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const flash = useRef<PageLabelFlash | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const pageText = stats ? readerPageText(stats, t) : null;
  const pageKey = pageText ? `${pageText.blocks}|${pageText.printed ?? ""}` : null;

  useEffect(() => {
    const f = createPageLabelFlash(setShown);
    flash.current = f;
    // Scroll does not bubble; catching it on the reading pane covers the
    // engine's own scroller, whatever element that is.
    const pane = root.current?.parentElement;
    const onScroll = () => f.poke();
    pane?.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      pane?.removeEventListener("scroll", onScroll, { capture: true });
      f.dispose();
      flash.current = null;
    };
  }, []);

  useEffect(() => {
    if (pageKey) flash.current?.poke();
  }, [pageKey]);

  return (
    <div
      ref={root}
      aria-hidden
      data-reader-page-label={shown ? "shown" : "hidden"}
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-1.5 z-2 flex justify-center transition-opacity duration-300 motion-reduce:transition-none",
        !shown && "opacity-0",
      )}
    >
      {pageText && (
        <span className="rounded-full bg-background px-2.5 py-0.5 text-[11px] leading-4 tracking-wide whitespace-nowrap text-faint-foreground [font-variant-numeric:tabular-nums]">
          {pageText.blocks}
          {pageText.printed && <span className="ml-1.5">{pageText.printed}</span>}
        </span>
      )}
    </div>
  );
}
