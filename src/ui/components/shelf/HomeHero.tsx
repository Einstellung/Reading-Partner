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
const COVER_TILT = "-rotate-[2.5deg]";
const COVER_SHADOW = "shadow-[0_22px_44px_-18px_rgb(37_41_34/0.34),0_3px_8px_rgb(37_41_34/0.08)]";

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
    <div className={cn("relative isolate flex-none", wide ? "w-[212px]" : "w-[150px]")}>
      {/* Behind the cover: his head and both eyes out past its right edge. */}
      <div
        ref={lumenRef}
        className={cn("absolute z-0", wide ? "-right-[78px] top-[5%] size-[120px]" : "-right-[64px] top-[3%] size-[100px]")}
      />
      {book ? (
        <button
          type="button"
          className={cn(
            "relative z-10 block w-full cursor-pointer overflow-hidden rounded-[3px] bg-card focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
            COVER_TILT,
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
            "relative z-10 block aspect-[3/4] w-full rounded-[3px]",
            COVER_TILT,
            book === undefined ? "animate-pulse bg-muted" : "border border-dashed border-border bg-page",
          )}
          aria-hidden="true"
        />
      )}
      {wide && (
        // Over the figures, anchored by its foot so a longer question grows up
        // into the air above the hero rather than down onto the date.
        <div ref={bubbleRef} className="absolute bottom-[calc(100%-22px)] left-[calc(100%+44px)] z-20 w-[min(24rem,calc(100vw-28rem))]" />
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
                wide ? "text-[124px]/[0.8]" : "text-[100px]/[0.8]",
              )}
            >
              {figures.page}
            </span>
            {figures.pages !== null && (
              <span
                aria-hidden="true"
                className={cn("ml-3 tabular-nums text-faint-foreground", wide ? "text-[24px]" : "text-[21px]")}
              >
                / {figures.pages}
              </span>
            )}
          </p>
        )}
        <h2
          className={cn(
            "m-0 line-clamp-2 font-bold text-muted-foreground",
            figures.page !== null && (wide ? "mt-6" : "mt-5"),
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
            className={cn("mt-3.5 h-[3px] overflow-hidden rounded-full bg-border", wide ? "w-[280px]" : "w-full")}
          >
            <div className="h-full rounded-full bg-accent-line" style={{ width: `${figures.progress * 100}%` }} />
          </div>
        )}
        <Button
          variant="cta"
          size="pill"
          className={cn(wide ? "mt-7 w-fit" : "mt-6 w-full")}
          onClick={onContinue}
        >
          {t("shell.vestibule.continueReading")}
          <IconArrowRight size={16} />
        </Button>
      </>
    );

  // A faint warm light behind the cover and the figures. On the wide page the
  // top 112px of it lies above the page's edge; the mask fades it in across that
  // edge so it does not end in a line against the white sheet.
  const glow = (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute -z-10 bg-[radial-gradient(closest-side,var(--color-hero-glow),transparent)]",
        wide
          ? "inset-x-[12%] -top-28 h-[460px] [mask-image:linear-gradient(to_bottom,transparent_24%,black_48%)]"
          : "-top-10 -right-24 h-[380px] w-[120%]",
      )}
    />
  );

  if (wide) {
    return (
      <section className="group/hero relative isolate pt-10" aria-label={t("shell.vestibule.continueReading")}>
        {glow}
        {/* The cover and the figures are one group, centred in the page. With a
            question in the bubble the figures sit under it, as in the
            reference; without one they centre on the cover. */}
        <div className="flex items-center justify-center gap-[72px] has-[[data-lumen=bubble]]:items-start">
          {cover}
          <div className="flex min-w-0 max-w-[24rem] flex-initial flex-col items-start group-has-[[data-lumen=bubble]]/hero:pt-[74px]">
            {eyebrow}
            <div className="mt-6 flex w-full flex-col items-start">{body}</div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="relative isolate" aria-label={t("shell.vestibule.continueReading")}>
      {glow}
      {eyebrow}
      <div className="mt-5 flex items-start">
        {cover}
        <div ref={bubbleRef} className="ml-[74px] mt-[30px] min-w-0 flex-1" />
      </div>
      <div className="mt-8 flex flex-col">{body}</div>
    </section>
  );
}
