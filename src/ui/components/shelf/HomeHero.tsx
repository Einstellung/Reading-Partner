// Today's hero (docs/51, 2026-12 plan A, "the book is the lead"): the book being
// read as a large tilted cover, the page the reader is on as a large numeral,
// the title, a thin bar and one dark Continue reading button. Lumen peeks out
// from behind the cover with the newest box card's question in a bubble; he
// and the bubble are drawn into the two slots here by LumenTop
// (companion/home-lumen.ts), which owns him, the box and the call.
//
// Two layouts: beside the sidebar the cover is on the left and the figures on
// the right; on the phone they stack under the cover.
//
// Rendering and event binding only. The lines and the figures are in today.ts.

import type { FileRef } from "../../../platform/app/topics";
import { useT } from "../../../i18n";
import { IconArrowRight } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import CoverBand from "./CoverBand";
import type { BookMeta } from "./file-title";
import { singleCoverTile } from "./topic-shelf";
import { heroEyebrow, heroFigures, heroFiguresLabel } from "./today";

export type HeroLayout = "wide" | "phone";

// Tracked small capitals in Latin scripts; CJK has no case and keeps the tracking.
const EYEBROW = "text-[12px] leading-4 font-semibold uppercase tracking-[0.08em] text-faint-foreground";
const COVER_SHAPE = "aspect-[19/29] translate-x-[4px] -rotate-[1.8deg] rounded-l-[4px] rounded-r-xl";
const COVER_SHADOW = "shadow-[0_24px_40px_-17px_rgb(37_41_34/0.33),0_5px_10px_-3px_rgb(37_41_34/0.14)]";

export function HomeHero({
  layout,
  book,
  meta,
  onContinue,
  onOpenLibrary,
  lumenRef,
  bubbleRef,
}: {
  layout: HeroLayout;
  // The book to resume, null when there is none, and undefined while the
  // library has not been read.
  book: { file: FileRef; title: string } | null | undefined;
  // Its reading state, undefined while it is read (shelf/use-book-meta.ts).
  meta: BookMeta | undefined;
  onContinue: () => void;
  onOpenLibrary: () => void;
  // Where Lumen and his bubble are drawn (companion/home-lumen.ts).
  lumenRef?: (el: HTMLElement | null) => void;
  bubbleRef?: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const wide = layout === "wide";
  const figures = heroFigures(book ? meta : undefined);
  const figuresLabel = heroFiguresLabel(figures);

  const cover = (
    <div className={cn("relative isolate flex-none", wide ? "w-[172px] lg:w-[190px]" : "w-[clamp(124px,37vw,144px)]")}>
      {/* His art reaches under the book. The full button stays beside it. */}
      <div
        ref={lumenRef}
        className={cn(
          "absolute left-[calc(100%+4px)] z-0 w-12",
          wide
            ? "top-[14%] h-[100px] [--companion-figure-inset:0_0_0_-52px]"
            : "top-[12%] h-20 [--companion-figure-inset:0_11px_0_-43px]",
        )}
      />
      {book ? (
        <button
          type="button"
          className={cn(
            "relative z-10 block w-full cursor-pointer overflow-hidden bg-card focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring [&>span]:h-full [&>span]:border-0",
            // The spine is a shallow edge across the image or the typeset cover.
            "after:pointer-events-none after:absolute after:inset-y-0 after:left-0 after:w-3 after:bg-[linear-gradient(to_right,rgb(37_41_34/0.1),transparent)]",
            COVER_SHAPE,
            COVER_SHADOW,
          )}
          aria-label={`${t("shell.vestibule.continueReading")}: ${book.title}`}
          onClick={onContinue}
        >
          <CoverBand tiles={singleCoverTile(book.file)} titlePlace="foot" />
        </button>
      ) : (
        <span
          className={cn(
            "relative z-10 block w-full",
            COVER_SHAPE,
            book === undefined ? "animate-pulse bg-muted" : "border border-dashed border-border bg-page",
          )}
          aria-hidden="true"
        />
      )}
      {wide && (
        <div ref={bubbleRef} className="absolute bottom-[calc(100%-23px)] left-[calc(100%+38px)] z-20 w-[min(24rem,calc(100vw-17rem))]" />
      )}
    </div>
  );

  const eyebrow = <p className={cn("m-0", EYEBROW)}>{heroEyebrow(new Date())}</p>;

  const body =
    book === undefined ? (
      <div className="flex flex-col" data-placeholder="card-body" aria-hidden="true">
        <div className="h-16 w-40 rounded bg-muted" />
        <div className="mt-4 h-4 w-3/5 rounded bg-muted" />
      </div>
    ) : book === null ? (
      <>
        <p className="m-0 max-w-[28rem] text-[15px] leading-relaxed text-muted-foreground">
          {t("shell.vestibule.nothingOpen")}
        </p>
        <Button variant="cta" size="pill" className={cn("mt-6", wide ? "w-fit" : "w-full")} onClick={onOpenLibrary}>
          {t("shell.vestibule.goToLibrary")}
        </Button>
      </>
    ) : (
      <>
        {figures.page !== null && (
          <p className="m-0 flex items-baseline" aria-label={figuresLabel ?? undefined}>
            <span
              aria-hidden="true"
              className={cn(
                "font-extrabold tracking-[-0.045em] text-foreground [font-variant-numeric:lining-nums_proportional-nums]",
                // Size and leading in one class: a leading class before a size
                // class is dropped by cn() (tailwind-merge), and the numeral
                // would stand in a 1.5 line box.
                wide ? "text-[108px]/[0.82] lg:text-[116px]/[0.82]" : "text-[92px]/[0.84]",
              )}
            >
              {figures.page}
            </span>
            {figures.pages !== null && (
              <span
                aria-hidden="true"
                className={cn("ml-2 tabular-nums text-faint-foreground", wide ? "text-[24px]" : "text-[20px]")}
              >
                / {figures.pages}
              </span>
            )}
          </p>
        )}
        <h2
          className={cn(
            "m-0 line-clamp-2 font-bold text-foreground",
            figures.page !== null && (wide ? "mt-5" : "mt-4"),
            wide ? "text-[20px]/[1.3]" : "text-[18px]/[1.3]",
          )}
        >
          {book.title}
        </h2>
        {figures.progress !== null && (
          <div
            role="progressbar"
            aria-label={t("shell.today.progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(figures.progress * 100)}
            className={cn("mt-3 h-[3px] w-full overflow-hidden rounded-full bg-border", wide && "max-w-[280px]")}
          >
            <div className="h-full rounded-full bg-accent-line/80" style={{ width: `${figures.progress * 100}%` }} />
          </div>
        )}
        <Button
          variant="cta"
          size="pill"
          className={cn(wide ? "mt-6 w-fit" : "mt-5 w-full")}
          onClick={onContinue}
        >
          {t("shell.vestibule.continueReading")}
          <IconArrowRight size={16} />
        </Button>
      </>
    );

  // The ellipse fades to transparent on every side before it meets the page edge.
  const glow = (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute -z-10 bg-[radial-gradient(closest-side,var(--color-hero-glow),transparent)]",
        wide
          ? "-top-7 -left-8 h-[300px] w-[min(100%,630px)]"
          : "-top-1 inset-x-0 h-[300px]",
      )}
    />
  );

  if (wide) {
    return (
      <section className="group/hero relative isolate pt-7" aria-label={t("shell.vestibule.continueReading")}>
        {glow}
        <div className="flex items-center gap-12 lg:gap-16 has-[[data-lumen=bubble]]:items-start">
          {cover}
          <div className="flex min-w-0 max-w-[24rem] flex-1 flex-col items-start group-has-[[data-lumen=bubble]]/hero:pt-16">
            {eyebrow}
            <div className="mt-5 flex w-full flex-col items-start">{body}</div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="relative isolate" aria-label={t("shell.vestibule.continueReading")}>
      {glow}
      {eyebrow}
      <div className="mt-4 flex items-start">
        {cover}
        <div ref={bubbleRef} className="mt-14 ml-14 min-w-0 flex-1" />
      </div>
      <div className="mt-12 flex flex-col">{body}</div>
    </section>
  );
}
