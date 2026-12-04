// The topics section of the phone home (docs/ui/22), minus React: the topics as
// the shelf orders them, four covers in all. The book being read is the hero
// above them (shelf/HomeHero.tsx), not a cover here.

import { t } from "../../../i18n";
import type { Topic } from "../../../platform/app/topics";
import { shelfHeaderLine, shelfOrder } from "../shelf/topic-shelf";

export const HOME_LIBRARY_COUNT = 4;

/** The topics drawn on the home, newest first. */
export function homeTopics(topics: readonly Topic[], count: number = HOME_LIBRARY_COUNT): Topic[] {
  return shelfOrder([...topics]).slice(0, Math.max(0, count));
}

/** The counts on the "All topics" row. */
export function libraryTotalsLine(topics: readonly Topic[]): string {
  return topics.length === 0 ? t("phone.home.noTopics") : shelfHeaderLine([...topics]);
}
