// The page number at the bottom centre of the reading view (iPad and desktop),
// the quiet line the phone reader draws in the same place. Unlike the phone's,
// it sits on a solid chip of the paper tone, so where it falls on body text the
// text under it is covered rather than read through.

import { useT } from "../../../i18n";
import type { ViewStats } from "../../../platform/app/reader-contract";
import { readerPageText } from "./reader-page-text";

export default function ReaderPageLabel({ stats }: { stats: ViewStats | null }) {
  const t = useT();
  if (!stats) return null;
  const pageText = readerPageText(stats, t);
  return (
    <div
      aria-hidden
      data-reader-page-label
      className="pointer-events-none absolute inset-x-0 bottom-1.5 z-2 flex justify-center"
    >
      <span className="rounded-full bg-background px-2.5 py-0.5 text-[11px] leading-4 tracking-wide whitespace-nowrap text-faint-foreground [font-variant-numeric:tabular-nums]">
        {pageText.blocks}
        {pageText.printed && <span className="ml-1.5">{pageText.printed}</span>}
      </span>
    </div>
  );
}
