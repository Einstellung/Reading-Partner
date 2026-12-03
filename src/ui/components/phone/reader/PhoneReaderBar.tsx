// The phone reader's bars (docs/82). Hidden while reading: a tap in the middle
// of the page brings both, and a turn, a scroll or another tap puts them away.
//
// The top bar is the way back, the book, and where the reader is in it. The
// bottom bar is the three things a reader reaches for: the Outline panel
// (outline, marks and prep), the Display sheet, and Learn, which opens the
// book's lesson (docs/77). There is no pen rack: marking starts from a hold on
// the words.
//
// With the bars away, two things stay: the page line at the foot of the
// screen, faint, and a dot at the top right when Learn has a reply waiting.
//
// While the bottom bar is up it fills the shell's composer slot, the way a
// conversation's composer does, so the companion's corner stands above it instead of on
// Learn (companion/corner-placement.ts).

import { useT } from "../../../../i18n";
import type { ViewStats } from "../../../../platform/app/reader-contract";
import type { LessonDot } from "../../../../reading/session/lesson-dot";
import { IconBookSparkle, IconChevronRight, IconOutline, IconTextSize } from "../../base/icons";
import { useComposerSlot } from "../../chat/call/composer-slot";
import { PHONE_CHROME_ICON, PHONE_CHROME_SURFACE } from "../../common/phone-chrome";
import { PHONE_KEY_EDGE_PX, PHONE_ROW_PX } from "../../companion/phone-row";
import { cn } from "../../lib/utils";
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
}) {
  const t = useT();
  const pageText = readerPageText(props.stats, t);
  const bookThread = t("phone.readerBar.learnThisBook");
  const dotWords: Record<Exclude<LessonDot, null>, string> = {
    writing: t("phone.readerBar.dotWriting"),
    unseen: t("phone.readerBar.dotUnseen"),
  };
  const position = props.status ?? pageText.blocks;
  const hidden = !props.shown;
  const lessonUp = !!props.lessonUp;
  const topHidden = hidden && !lessonUp;
  const keyOnly = !!props.overCard || lessonUp;
  const cornerSlot = useComposerSlot();

  return (
    <>
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-1 z-2 text-center text-[11px] tracking-wide text-faint-foreground opacity-70 transition-opacity duration-200 [font-variant-numeric:tabular-nums]",
          props.shown && "opacity-0",
        )}
        aria-hidden
      >
        {position}
      </div>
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

      <header
        data-reader-chrome="top"
        aria-hidden={topHidden || undefined}
        className={cn(
          "absolute inset-x-0 top-0 flex items-center gap-1 py-1 transition-transform duration-[240ms] ease-out motion-reduce:transition-none",
          // On Lumen's call card and over the lesson sheet only the back key shows.
          !keyOnly && "bg-background/95 backdrop-blur-md",
          keyOnly ? cn("pointer-events-none", OVERLAY_Z.floatingTop) : "z-5",
          topHidden && "pointer-events-none -translate-y-full",
        )}
        style={{
          paddingInline: PHONE_KEY_EDGE_PX,
          height: props.lumenRow ? PHONE_ROW_PX : undefined,
          paddingBottom: props.lumenRow ? 4 : undefined,
        }}
      >
        <Button
          variant="link"
          size="icon-touch"
          className={cn("group flex-none rounded-full text-muted-foreground", keyOnly && !topHidden && "pointer-events-auto")}
          title={lessonUp ? t("phone.bookLesson.backToPage") : t("phone.readerBar.backToShelf")}
          aria-label={lessonUp ? t("phone.bookLesson.backToPage") : t("phone.readerBar.backToShelf")}
          onClick={lessonUp ? props.onCloseLesson : props.onBack}
        >
          <span className={cn(PHONE_CHROME_ICON, "[&_svg]:rotate-180")} aria-hidden>
            <IconChevronRight size={18} />
          </span>
        </Button>
        {/* With Lumen in the middle the title gives way, and the page line stays beside the back key. */}
        {props.lumenRow ? null : (
          <span className="min-w-0 flex-1 truncate font-display text-[15px] font-medium text-foreground">
            {props.title}
          </span>
        )}
        <span className={cn(
          "px-1 text-[12px] whitespace-nowrap text-faint-foreground [font-variant-numeric:tabular-nums]",
          props.lumenRow ? "max-w-[calc(50%-8rem)] truncate" : "flex-none",
          keyOnly && "invisible",
        )}>
          {position}
          {!props.status && pageText.printed && (
            <span className="ml-1.5 text-faint-foreground">{pageText.printed}</span>
          )}
        </span>
      </header>

      <nav
        ref={hidden ? undefined : cornerSlot}
        data-reader-chrome="bottom"
        aria-label={t("phone.readerBar.tools")}
        aria-hidden={hidden || undefined}
        className={cn(
          PHONE_CHROME_SURFACE,
          "absolute inset-x-3 bottom-3 z-5 mx-auto grid max-w-xs grid-cols-3 px-2 py-1 transition-[translate,opacity] duration-[240ms] ease-out motion-reduce:transition-none",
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
          onClick={props.onLearn}
        >
          <IconBookSparkle size={18} />
          {props.learnDot && (
            <span
              data-lesson-dot={props.learnDot}
              className={cn(
                "absolute top-1 left-[calc(50%+7px)] size-2 rounded-full bg-accent-line ring-2 ring-card",
                props.learnDot === "writing" && "animate-pulse motion-reduce:animate-none",
              )}
            />
          )}
        </BarTool>
      </nav>
    </>
  );
}

function BarTool(props: {
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="relative min-w-0 flex-col gap-0.5 rounded-full text-[11px] font-normal text-muted-foreground"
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
