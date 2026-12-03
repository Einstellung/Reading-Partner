// The chrome the three meals screens share (docs/73): the column they are drawn
// in, the bar at the top of each, and the line TheMealDB's terms ask for.
//
// Rendering only. Nothing here decides anything — what a screen is called and
// what its Ask button says are the caller's, because the caller is the one that
// knows which day it is looking at.

import { openExternal } from "../../../platform/app/external-link";
import { useT } from "../../../i18n";
import { Button } from "../ui/button";
import { IconSparkle } from "../base/icons";
import { cn } from "../lib/utils";
import { useRowBack } from "../companion/phone-row";
import type { MealCells } from "../../../meals/nutrition/solve";
import { cellMarks, cellsAriaLabel } from "../../../meals/screen/screen-lines";
import type { TargetsSummary } from "../../../meals/screen/view";

/** The one column all three screens are drawn in: phone width, centred wider. */
export function MealsColumn({ children }: { children: React.ReactNode }) {
  // No padding above: the bar below is sticky, and a band of page above it is a
  // band the cards scroll through in full view before the blur catches them.
  // The bar carries that space itself instead.
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col px-4 pb-5 sm:px-6 sm:pb-8">
      {children}
    </div>
  );
}

function BackArrow() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

/**
 * The bar at the top of a meals screen: where it came from, what it is, and the
 * one button that opens the conversation about it.
 *
 * The Ask label changes with the screen — "Ask about shopping", "Ask about
 * Thursday" — because the thread is one standing conversation and the label is
 * the only thing that says which part of it the reader is about to talk about.
 */
export function MealsHeader({
  title,
  weekday,
  note,
  askLabel,
  onAsk,
  onBack,
  children,
}: {
  title: string;
  // Beside the title when the title is not already a weekday ("Today Monday").
  weekday?: string | null;
  // A short line after the title (the prep's end time while it runs).
  note?: string | null;
  // Left out on the onboarding thread, which is a conversation of its own.
  askLabel?: string;
  onAsk?: () => void;
  onBack?: () => void;
  // A full-width line under the bar that stays with it (the prep's 「现在」 card while it runs).
  children?: React.ReactNode;
}) {
  const t = useT();
  // Under Lumen's row on the phone the way back is in his row (phone-row.ts):
  // no bar, the title and the Ask chip are the page's first lines.
  const rowBack = useRowBack();
  if (rowBack) {
    return (
      <>
        <div className="mb-4 pt-1">
          <h1 className="m-0 flex items-baseline gap-2 font-display text-[22px] font-semibold leading-tight text-foreground">
            <span className="min-w-0 truncate">{title}</span>
            {weekday && <span className="flex-none text-[14px] font-normal text-faint-foreground">{weekday}</span>}
          </h1>
          {note && <p className="m-0 mt-1 text-[13px] font-medium tabular-nums text-accent-line">{note}</p>}
          {askLabel && onAsk && (
            <Button variant="secondary" size="chip" className="mt-3" onClick={onAsk} title={askLabel}>
              <IconSparkle size={14} /> <span className="whitespace-nowrap">{askLabel}</span>
            </Button>
          )}
        </div>
        {children && (
          <div className="sticky top-0 z-10 -mx-4 mb-4 bg-background/85 px-4 py-1.5 backdrop-blur">{children}</div>
        )}
      </>
    );
  }
  const bar = (
    <>
      {onBack && (
        <button
          type="button"
          aria-label={t("meals.back")}
          className="-ml-2 flex h-11 w-9 flex-none items-center justify-center text-muted-foreground can-hover:hover:text-foreground"
          onClick={onBack}
        >
          <BackArrow />
        </button>
      )}
      {note ? (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-display text-[17px] font-semibold leading-tight text-foreground">{title}</span>
          <span className="truncate text-[12px] font-medium leading-tight tabular-nums text-accent-line">{note}</span>
        </span>
      ) : (
        <span className="min-w-0 truncate font-display text-[17px] font-semibold text-foreground">
          {title}
        </span>
      )}
      {weekday && <span className="flex-none text-[13px] text-faint-foreground">{weekday}</span>}
      <span className="flex-1" />
      {askLabel && onAsk && (
        <Button variant="secondary" size="chip" onClick={onAsk} title={askLabel}>
          <IconSparkle size={14} /> <span className="whitespace-nowrap">{askLabel}</span>
        </Button>
      )}
    </>
  );
  const box = "sticky top-0 z-10 -mx-4 mb-4 border-b border-border-subtle bg-background/85 px-4 pb-1.5 pt-3 backdrop-blur sm:-mx-6 sm:mb-6 sm:px-6 sm:pb-2 sm:pt-5";
  const row = "flex items-center gap-2 sm:gap-3";
  if (!children) return <div className={cn(box, row)}>{bar}</div>;
  return (
    <div className={box}>
      <div className={row}>{bar}</div>
      {children}
    </div>
  );
}

/**
 * TheMealDB's terms ask for a link back wherever their artwork is used, and
 * every ingredient picture in this line is theirs. One line, at the foot of
 * each of the three screens, opened in the system browser like every other
 * outbound link.
 */
export function PhotoCredit() {
  const t = useT();
  return (
    <p className="mt-8 text-[11px] leading-snug text-faint-foreground">
      {t("meals.photoCreditPrefix")}{" "}
      <button
        type="button"
        className="underline underline-offset-2 can-hover:hover:text-muted-foreground"
        onClick={() => openExternal("https://www.themealdb.com")}
      >
        TheMealDB
      </button>
    </p>
  );
}

/** The chevron a row that opens something carries. */
export function Chevron() {
  return (
    <span aria-hidden="true" className="flex-none text-[17px] leading-none text-muted-strong">
      ›
    </span>
  );
}

/** "Training day" or "Rest day", as a pill; training in the accent. */
export function DayKindTag({ training, short }: { training: boolean; short?: boolean }) {
  const t = useT();
  const word = short
    ? training
      ? t("meals.training")
      : t("meals.rest")
    : training
      ? t("meals.trainingDay")
      : t("meals.restDay");
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border bg-background px-2 text-[12px] leading-[18px]",
        training ? "border-accent-line text-accent-line" : "border-border text-faint-foreground",
      )}
    >
      {word}
    </span>
  );
}

/** The three squares a meal carries: protein, veg, carbs, filled when met. */
export function Cells({ cells, big }: { cells: MealCells; big?: boolean }) {
  return (
    <span className="inline-flex flex-none gap-[3px]" aria-label={cellsAriaLabel(cells)} role="img">
      {cellMarks(cells).map((c) => (
        <i
          key={c.short}
          aria-hidden="true"
          className={cn(
            "rounded-[4px] text-center not-italic",
            big ? "h-[22px] px-2 text-[12px] leading-[20px]" : "h-[18px] min-w-[18px] px-1 text-[10px] leading-[16px]",
            c.on
              ? "border border-primary bg-primary text-primary-foreground"
              : "border border-dashed border-secondary-border text-faint-foreground",
          )}
        >
          {big ? c.long : c.short}
        </i>
      ))}
    </span>
  );
}

/** A small accent link inside a card: "How it's calculated ›". */
export function CardLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <Button variant="link" size="link" className="text-[13px] text-accent-line" onClick={onClick}>
      {children}
    </Button>
  );
}

/** The small uppercase label a card's corners carry. */
/** Tonight's notes for tomorrow (docs/671), one quiet line each: no card, nothing to dismiss. */
export function TonightLines({ notes, className }: { notes: readonly string[]; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      {notes.map((note) => (
        <p key={note} className="m-0 text-[13px] leading-snug text-muted-foreground">
          {note}
        </p>
      ))}
    </div>
  );
}

/** A dish's cuisine as a small chip: on the prep page's pot card and the meal page's dish card. */
export function CuisineTag({ children }: { children: React.ReactNode }) {
  return <span className="flex-none rounded-full bg-muted-soft px-2 py-0.5 text-[11px] text-muted-foreground">{children}</span>;
}

export function CardLabel({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span
      className={cn(
        "text-[11px] font-medium uppercase tracking-wider",
        accent ? "text-accent-line" : "text-faint-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** Daily targets: training and rest side by side, the week in one line, the way to the method. */
export function TargetsCard({
  summary,
  onMethod,
}: {
  summary: TargetsSummary;
  onMethod?: () => void;
}) {
  const t = useT();
  const rows: { label: string; key: "kcal" | "protein" | "fat" | "carbs"; unit: string; big?: boolean }[] = [
    { label: t("meals.calories"), key: "kcal", unit: t("meals.unit.kcal"), big: true },
    { label: t("meals.protein"), key: "protein", unit: t("meals.unit.g") },
    { label: t("meals.fat"), key: "fat", unit: t("meals.unit.g") },
    { label: t("meals.carbs"), key: "carbs", unit: t("meals.unit.g") },
  ];
  return (
    <section className="rounded-2xl border border-border-soft bg-card p-5">
      <div className="flex items-baseline gap-2">
        <CardLabel>{t("meals.dailyTargets")}</CardLabel>
        <span className="flex-1" />
        <CardLabel accent>{summary.goal}</CardLabel>
      </div>
      <table className="mt-2.5 w-full border-collapse tabular-nums">
        <thead>
          <tr>
            <th />
            {summary.columns.map((c) => (
              <th key={c.kind} className="pb-1.5 text-right text-[12px] font-normal text-faint-foreground">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border-subtle">
              <td className="py-[7px] text-left text-[14px] text-muted-foreground">{r.label}</td>
              {summary.columns.map((c) => (
                <td key={c.kind} className="py-[7px] text-right text-[14px] text-foreground">
                  <span className={r.big ? "font-display text-[19px]" : undefined}>{c[r.key]}</span>{" "}
                  <span className="text-[12px] text-faint-foreground">{r.unit}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 mt-2.5 text-[13px] leading-relaxed text-muted-foreground">{summary.line}</p>
      {summary.warning && (
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-destructive">{summary.warning}</p>
      )}
      {onMethod && (
        <div className="mt-2">
          <CardLink onClick={onMethod}>{t("meals.howCalculated")}</CardLink>
        </div>
      )}
    </section>
  );
}
