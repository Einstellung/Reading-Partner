import type { BoxItem, BoxItemState, BoxOrigin } from "../../../box/types";
import { annotationPage, isPageMark, type Annotation } from "../../../platform/app/reader-contract";
import { intakeIdOfItem } from "../../../reading/ingest/intake-box";
import type { Citation } from "../../../reading/prep/anchors";
import { markedPassage } from "./box-context";
import type { ExperimentGates } from "../base/experiment-gates";

/** The source door conversation of a pinned link intake. */
export type DoorFocus = { intakeId: string };

export function intakeBoxDestination(
  item: Pick<BoxItem, "kind" | "body" | "origin">,
): { date: string; focus: DoorFocus } | null {
  const intakeId = intakeIdOfItem(item);
  return intakeId && item.origin.place === "door" ? { date: item.origin.date, focus: { intakeId } } : null;
}

export function doorFocusSelector(focus: DoorFocus): string {
  const id = focus.intakeId.replace(/["\\]/g, (character) => `\\${character}`);
  return `[data-intake-id="${id}"]`;
}

export function doorFocusKey(focus: DoorFocus | undefined): string {
  return focus ? `intake:${focus.intakeId}` : "";
}

/** A card in the wide lesson can uncover the current document at a page or a marked passage. */
export function lessonBoxCitation(
  origin: BoxOrigin,
  docId: string | null,
  annotations: ReadonlyMap<string, Annotation>,
): Extract<Citation, { kind: "page" }> | null {
  if (origin.place !== "book" || origin.bookId !== docId) return null;
  const mark = origin.annotationId ? annotations.get(origin.annotationId) : undefined;
  if (mark && isPageMark(mark)) {
    const page = annotationPage(mark as { position?: { pageIndex?: number } });
    if (page !== null && Number.isInteger(page) && page > 0) {
      const quote = markedPassage(mark);
      return { kind: "page", page, ...(quote ? { quote } : {}) };
    }
  }
  const page = origin.page;
  return page !== undefined && Number.isInteger(page) && page > 0 ? { kind: "page", page } : null;
}

/**
 * Whether a card stays in the box until the reader decides what it asks: a
 * link intake's, until its topic is picked. Following it does not move it and
 * it cannot be pressed away; the pick takes it out (reading/ingest/intake-box.ts).
 */
export function staysUntilDecided(item: Pick<BoxItem, "kind" | "body">): boolean {
  return intakeIdOfItem(item) !== null;
}

/** The state a followed card moves to, or null for one that stays until decided. */
export function stateAfterFollow(item: Pick<BoxItem, "kind" | "body">): BoxItemState | null {
  return staysUntilDecided(item) ? null : "told";
}

/**
 * The cards of a line whose experiment is off are not drawn (platform/experiments):
 * one from the meals page while meals is hidden. They stay in the box untouched
 * and come back with the switch. The briefing's (Intel, removed 2026-11), by
 * origin or as a brief's issue, are never drawn; they stay in the box untouched.
 */
const BRIEF_ISSUE_KIND = "brief-issue";

export function shownBoxItems<T extends Pick<BoxItem, "origin" | "kind" | "body">>(
  items: readonly T[],
  gates: Pick<ExperimentGates, "meals">,
): T[] {
  return items.filter(
    (item) =>
      (gates.meals || item.origin.place !== "meals") &&
      item.origin.place !== "briefing" &&
      item.kind !== BRIEF_ISSUE_KIND,
  );
}
