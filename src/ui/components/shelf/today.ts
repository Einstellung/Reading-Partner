// The lines on the Today screen (docs/51), minus React. Every one of them is
// computed from something already on disk — a reading position, an annotation
// file. Nothing here goes through the model: a sentence a model wrote about what
// you are reading is a sentence that can be wrong about a number the app already
// knows (memory: no facts through the model).

import { readingProgress, type BookMeta } from "./file-title";
import { formatDateTime, t } from "../../../i18n";

// The greeting after the date on Today's hero, by the hour on the device.
export type GreetingKey = "shell.today.morning" | "shell.today.afternoon" | "shell.today.evening";

export function greetingKey(hour: number): GreetingKey {
  if (hour >= 5 && hour < 12) return "shell.today.morning";
  if (hour >= 12 && hour < 18) return "shell.today.afternoon";
  return "shell.today.evening";
}

// The line over the hero's page number: the day as the locale writes it, then
// the greeting.
export function heroEyebrow(now: Date): string {
  const day = formatDateTime(now, { weekday: "long", month: "long", day: "numeric" });
  return `${day} · ${t(greetingKey(now.getHours()))}`;
}

// What the hero shows of the book being read: the page the reader is on, the
// book's length, and how far in that is. A page past the end (a stale position
// in a re-imported, shorter file) is shown as the last page, as the bar is
// drawn full. The length is shown only beside a page: "/ 165" alone says nothing.
export interface HeroFigures {
  page: number | null;
  pages: number | null;
  progress: number | null;
}

export function heroFigures(meta: BookMeta | undefined): HeroFigures {
  const pages = meta?.pages || null;
  if (!meta?.page) return { page: null, pages: null, progress: null };
  return {
    page: pages ? Math.min(meta.page, pages) : meta.page,
    pages,
    progress: readingProgress(meta),
  };
}

// The hero's figures read out: the numeral and "/ 165" are two pieces of type,
// and a screen reader should hear one phrase.
export function heroFiguresLabel(figures: HeroFigures): string | null {
  if (figures.page === null) return null;
  return figures.pages
    ? t("shell.today.pageOf", { page: figures.page, pages: figures.pages })
    : t("shell.today.page", { page: figures.page });
}
