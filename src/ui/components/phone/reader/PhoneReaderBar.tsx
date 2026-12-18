// The phone reader's bars (docs/82). Hidden while reading: a tap in the middle
// of the page brings both, and a turn, a scroll or another tap puts them away.
//
// The top bar is the way back, the book, and where the reader is in it, as
// frosted capsules floating over the page like the iPad's. The bottom bar
// opens the Outline panel (outline, marks and prep), the Display sheet, the
// book's lesson (docs/77), and the audiobook when enabled. There is no pen
// rack: marking starts from a hold on the words.
//
// With the bars away nothing is drawn over the text but a dot at the top right
// when Learn has a reply waiting; the page line shows only in the top bar.
//
// While the bottom bar is up it fills the shell's composer slot, the way a
// conversation's composer does, so the companion's corner stands above it instead of on
// Learn (companion/corner-placement.ts).

import { useT } from "../../../../i18n";
import type { ViewStats } from "../../../../platform/app/reader-contract";
import type { LessonDot } from "../../../../reading/session/lesson-dot";
import type { BookPrepStatus } from "../../../../reading/session/book-prep";
import { IconHeadphones } from "../../audiobook/icons";
import { IconBookSparkle, IconChevronLeft, IconOutline, IconTextSize } from "../../base/icons";
import { inertWhen, useArmedWhenShown } from "../../base/presence";
import { useComposerSlot } from "../../chat/call/composer-slot";
import { PHONE_KEY_EDGE_PX, PHONE_ROW_PX } from "../../companion/phone-row";
import { cn } from "../../lib/utils";
import { BAR_CONTROL, BAR_GROUP, CHROME_SURFACE } from "../../base/chrome";
import { readerPageText } from "../../reader/reader-page-text";
import { Button } from "../../ui/button";
import { OVERLAY_Z } from "../../ui/overlay";

export default function PhoneReaderBar(props: {
  shown: boolean;
  title: string;
  // The cutting line while the pages are being laid out, or null.
  status: string | null;
  stats: ViewStats | null;
  onBack: () => void;
  onOutline: () => void;
  onDisplay: () => void;
  // Learn. Absent until the book is open: the lesson reads the book's bytes.
  onLearn?: () => void;
  onAudiobook?: () => void;
  // The lesson left open behind the page: a reply being written, or one that
  // finished while the reader was on the page (lesson-dot.ts).
  learnDot: LessonDot;
  // A panel is up: the dot over the page steps aside for it.
  covered: boolean;
  /** Lumen stands in the top bar's middle and the call key at its right (companion/phone-row.ts). */
  lumenRow?: boolean;
  /** Lumen's call card covers the bar: only the back key stands on it. */
  overCard?: boolean;
  /** The lesson sheet is up: only the back key stands in Lumen's row, and it closes the sheet. */
  lessonUp?: boolean;
  onCloseLesson?: () => void;
  prepStatus?: BookPrepStatus;
}) {
  const t = useT();
  const pageText = readerPageText(props.stats, t);
  const bookThread = t("phone.readerBar.learnThisBook");
  const audiobookLabel = t("reader.audiobook.open");
  const dotWords: Record<Exclude<LessonDot, null>, string> = {
    writing: t("phone.readerBar.dotWriting"),
    unseen: t("phone.readerBar.dotUnseen"),
  };
  const position = props.status ?? pageText.blocks;
  const hidden = !props.shown;
  const lessonUp = !!props.lessonUp;
  const topHidden = hidden && !lessonUp;
  const keyOnly = !!props.overCard || lessonUp;
  // Out of reach while away, and for a beat after coming back, so the tap that
  // brought the bar does not also press what appears under it.
  const armed = useArmedWhenShown(!topHidden);
  const cornerSlot = useComposerSlot();
  const prepLit = props.prepStatus === "ready";
  const prepBusy = props.prepStatus === "extracting" || props.prepStatus === "running";
  const prepUnlit = Boolean(props.prepStatus && props.prepStatus !== "ready");

  return (
    <>
      {props.learnDot && hidden && !props.covered && (
        <span
          aria-hidden
          data-lesson-dot-page={props.learnDot}
          className={cn(
            "pointer-events-none absolute right-3.5 z-2 h-2 w-2 rounded-full bg-accent-line shadow-[0_0_0_2px_var(--background)]",
            props.learnDot === "writing" && "animate-pulse motion-reduce:animate-none",
          )}
          style={{ top: 10 }}
        />
      )}

      {/* The top bar floats as capsules over the page, the iPad's (base/
          chrome.ts): the back key on its own, and the book with where the
          reader is in it. The band around them has no ground and lets a tap
          through to the page. With Lumen in the row's middle the title gives
          way and the page line keeps a small capsule beside the back key; on
          his call card and over the lesson sheet only the back key stands. */}
      <header
        data-reader-chrome="top"
        aria-hidden={topHidden || undefined}
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 transition-[transform,opacity] duration-slow ease-standard motion-reduce:transition-none",
          !props.lumenRow && "py-2",
          keyOnly ? OVERLAY_Z.floatingTop : "z-5",
          topHidden && "-translate-y-[calc(100%+0.5rem)] opacity-0",
        )}
        style={{
          paddingInline: PHONE_KEY_EDGE_PX,
          height: props.lumenRow ? PHONE_ROW_PX : undefined,
        }}
        {...inertWhen(!armed)}
      >
        <span className={cn(BAR_GROUP, !armed && "pointer-events-none")}>
          <Button
            variant="ghost"
            size="icon"
            className={BAR_CONTROL}
            title={lessonUp ? t("phone.bookLesson.backToPage") : t("phone.readerBar.backToShelf")}
            aria-label={lessonUp ? t("phone.bookLesson.backToPage") : t("phone.readerBar.backToShelf")}
            onClick={lessonUp ? props.onCloseLesson : props.onBack}
          >
            <IconChevronLeft size={20} />
          </Button>
        </span>
        {!keyOnly && (
          <span
            className={cn(
              BAR_GROUP,
              "h-11 min-w-0 gap-2",
              props.lumenRow
                ? "max-w-[calc(50%-7.75rem)] shrink px-2.5 coarse:px-2.5"
                : "flex-1 shrink pr-1.5 pl-3.5 coarse:pr-1.5 coarse:pl-3.5",
              !armed && "pointer-events-none",
            )}
          >
            {props.lumenRow ? null : (
              <span className="min-w-0 flex-1 truncate font-display text-body font-medium text-foreground">
                {props.title}
              </span>
            )}
            <span
              className={cn(
                "min-w-0 truncate rounded-full text-meta font-medium whitespace-nowrap text-muted-foreground [font-variant-numeric:tabular-nums]",
                !props.lumenRow && "bg-muted/70 px-2 py-0.5",
              )}
            >
              {position}
              {!props.status && pageText.printed && (
                <span className="ml-1.5 text-faint-foreground">{pageText.printed}</span>
              )}
            </span>
          </span>
        )}
        {!keyOnly && !props.lumenRow && props.onAudiobook && (
          <span className={cn(BAR_GROUP, !armed && "pointer-events-none")}>
            <Button
              variant="ghost"
              size="icon"
              data-audiobook-trigger="phone-topbar"
              data-prep-status={props.prepStatus}
              className={cn(
                BAR_CONTROL,
                "w-auto gap-1 px-2.5 text-caption font-medium coarse:w-auto",
                prepLit && "text-accent-line",
                prepUnlit && "opacity-45",
                !armed && "pointer-events-none",
              )}
              aria-label={audiobookLabel}
              onClick={props.onAudiobook}
            >
              <IconHeadphones size={16} />
              <span>{audiobookLabel}</span>
              {prepBusy && (
                <span aria-hidden className="size-1.5 rounded-full bg-accent-line animate-pulse motion-reduce:animate-none" />
              )}
            </Button>
          </span>
        )}
      </header>

      <nav
        ref={hidden ? undefined : cornerSlot}
        data-reader-chrome="bottom"
        aria-label={t("phone.readerBar.tools")}
        aria-hidden={hidden || undefined}
        className={cn(
          CHROME_SURFACE,
          "absolute inset-x-3 bottom-3 z-5 mx-auto grid px-2 py-1 transition-[translate,opacity] duration-[240ms] ease-out motion-reduce:transition-none",
          props.onAudiobook ? "grid-cols-4 max-w-sm" : "grid-cols-3 max-w-xs",
          hidden && "pointer-events-none translate-y-[calc(100%+0.75rem)] opacity-0",
        )}
      >
        <BarTool label={t("phone.readerBar.outline")} onClick={props.onOutline}>
          <IconOutline size={18} />
        </BarTool>
        <BarTool label={t("phone.readerBar.display")} onClick={props.onDisplay}>
          <IconTextSize size={18} />
        </BarTool>
        <BarTool
          label={t("phone.readerBar.learn")}
          ariaLabel={bookThread + (props.learnDot ? dotWords[props.learnDot] : "")}
          title={bookThread}
          disabled={!props.onLearn}
          className={cn(prepLit && "text-accent-line", prepUnlit && "opacity-45")}
          dataPrepStatus={props.prepStatus}
          onClick={props.onLearn}
        >
          <IconBookSparkle size={18} />
          {(props.learnDot || prepBusy) && (
            <BarDot
              dataLessonDot={props.learnDot ?? undefined}
              pulse={props.learnDot === "writing" || (!props.learnDot && prepBusy)}
            />
          )}
        </BarTool>
        {props.onAudiobook && (
          <BarTool
            label={audiobookLabel}
            title={audiobookLabel}
            ariaLabel={audiobookLabel}
            className={cn(prepLit && "text-accent-line", prepUnlit && "opacity-45")}
            dataPrepStatus={props.prepStatus}
            onClick={props.onAudiobook}
          >
            <IconHeadphones size={18} />
            {prepBusy && <BarDot pulse />}
          </BarTool>
        )}
      </nav>
    </>
  );
}

function BarDot(props: { dataLessonDot?: Exclude<LessonDot, null>; pulse?: boolean }) {
  return (
    <span
      aria-hidden
      data-lesson-dot={props.dataLessonDot}
      className={cn(
        "absolute top-1 left-[calc(50%+7px)] size-2 rounded-full bg-accent-line ring-2 ring-card",
        props.pulse && "animate-pulse motion-reduce:animate-none",
      )}
    />
  );
}

function BarTool(props: {
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  dataPrepStatus?: BookPrepStatus;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      data-prep-status={props.dataPrepStatus}
      className={cn(
        "relative min-w-0 flex-col gap-0.5 rounded-full text-[11px] font-normal text-muted-foreground",
        props.className,
      )}
      title={props.title ?? props.label}
      aria-label={props.ariaLabel ?? props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
      <span aria-hidden>{props.label}</span>
    </Button>
  );
}
