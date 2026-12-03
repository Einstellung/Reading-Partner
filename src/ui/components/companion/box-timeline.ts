// The box in the companion's conversation (docs/68, 2026-10-15): which open items are
// drawn as cards in the day's timeline, and where among the rows.
//
// Today's conversation shows every item still in the box, the ones left from
// earlier days included, each at the moment it arrived; an item from before the
// first line of the day stands above it. An earlier day opened from a card is
// that day as it was, with no box in it.
//
// An item whose own card is already a row of the conversation is not drawn a
// second time: a link intake's item is the intake card itself on the day the
// link was taken (and what cardsHere folded under it goes with it).
//
// The rows made here are for drawing only. The conversation the model is sent
// and the file the day is written to are the hook's own rows, never these.

import { BOX_CARD_DISMISS_OP, BOX_CARD_FOLLOW_OP, BOX_CARD_ID_PREFIX, type BoxItemCard } from "../../../box/card";
import { boxCardContextText } from "../../../box/card-context";
import type { BoxItem } from "../../../box/types";
import type { ThreadMessage as StoredMessage } from "../../../platform/app/threads";
import { intakeIdOfItem } from "../../../reading/ingest/intake-box";
import { cardRow, messageToParts, toPersistedCardPart } from "../chat/chatParts";
import type { ThreadMessage } from "../chat/types";
import { staysUntilDecided } from "./box-jump";
import { boxCardContext } from "./box-context";
import type { BoxItems } from "./use-box-items";

export function boxCardId(itemId: string): string {
  return `${BOX_CARD_ID_PREFIX}${itemId}`;
}

/** The item a card id names, or null for any other card. */
export function itemIdOfBoxCard(cardId: string): string | null {
  return cardId.startsWith(BOX_CARD_ID_PREFIX) ? cardId.slice(BOX_CARD_ID_PREFIX.length) : null;
}

/** The intakes whose cards are rows of this conversation. */
function intakesDrawn(messages: readonly ThreadMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const m of messages) {
    for (const part of messageToParts(m)) {
      if (part.type === "card" && part.card.kind === "link-intake") ids.add(part.card.intakeId);
    }
  }
  return ids;
}

/**
 * The items drawn as cards in a conversation, oldest first. `items` is what
 * this device shows (box-cards.ts cardsHere); `today` is whether the
 * conversation open is today's.
 */
export function timelineItems(
  items: readonly BoxItem[],
  messages: readonly ThreadMessage[],
  today: boolean,
): BoxItem[] {
  if (!today) return [];
  const drawn = intakesDrawn(messages);
  const delivered = new Set(deliveredBoxItems(messages).map((item) => item.id));
  const hiddenBoxes = new Set<string>();
  for (const item of items) {
    const intakeId = intakeIdOfItem(item);
    if (intakeId !== null && drawn.has(intakeId)) hiddenBoxes.add(item.boxId);
  }
  return items
    .filter((item) => !hiddenBoxes.has(item.boxId) && !delivered.has(item.id))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

/** The card one item is drawn as. */
export function boxCardPayload(item: BoxItem, titles: Readonly<Record<string, string>>): BoxItemCard {
  return {
    kind: "box-item",
    item,
    bookTitle: item.origin.place === "book" ? (titles[item.origin.bookId] ?? null) : null,
    pinned: staysUntilDecided(item),
  };
}

/**
 * The rows drawn: the conversation's own, with a card row for each item at the
 * moment it arrived. A card never goes below a reply still being written or a
 * line still queued for the running turn — those are the live edge of the
 * conversation and stay at the bottom.
 */
export function withBoxCards(
  messages: readonly ThreadMessage[],
  items: readonly BoxItem[],
  titles: Readonly<Record<string, string>>,
): ThreadMessage[] {
  if (items.length === 0) return messages as ThreadMessage[];
  const out: ThreadMessage[] = [];
  let next = 0;
  const sorted = [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  for (const m of messages) {
    const live = m.streaming === true || m.queued === true;
    while (next < sorted.length && (live || sorted[next].createdAt <= m.ts)) {
      out.push(cardRow(boxCardId(sorted[next].id), boxCardPayload(sorted[next], titles), sorted[next].createdAt));
      next++;
    }
    out.push(m);
  }
  for (; next < sorted.length; next++) {
    out.push(cardRow(boxCardId(sorted[next].id), boxCardPayload(sorted[next], titles), sorted[next].createdAt));
  }
  return out;
}

/**
 * The book's lesson (docs/74, DESIGN.md 课堂): the box's open items, oldest
 * first, as cards right after the passage the reader last brought in from the
 * page — the lesson mentions them when it opens there. No passage brought in,
 * or an empty box, hands the rows back untouched.
 */
export function withLessonBoxCards(
  messages: readonly ThreadMessage[],
  items: readonly BoxItem[],
  titles: Readonly<Record<string, string>>,
): ThreadMessage[] {
  const fresh = timelineItems(items, messages, true);
  if (!fresh.length) return messages as ThreadMessage[];
  let at = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user" && messages[i].readingHere) {
      at = i;
      break;
    }
  }
  if (at < 0) return messages as ThreadMessage[];
  const ts = messages[at].ts;
  const cards = fresh.map((item) => cardRow(boxCardId(item.id), boxCardPayload(item, titles), ts));
  return [...messages.slice(0, at + 1), ...cards, ...messages.slice(at + 1)];
}

/** The stored card rows, carrying the context the model replays next turn. */
export function boxDeliveryRows(
  messages: readonly ThreadMessage[],
  box: BoxItems,
  now: number,
): { item: BoxItem; message: StoredMessage }[] {
  let at = messages.reduce((latest, row) => Math.max(latest, row.ts + 1), now);
  return timelineItems(box.items, messages, true).map((item) => {
    const id = boxCardId(item.id);
    const payload = boxCardPayload(item, box.titles);
    return {
      item,
      message: {
        id,
        role: "ai",
        ts: at++,
        insertByTime: true,
        text: boxCardContextText(box.contexts[item.id] ?? boxCardContext(item, payload.bookTitle ?? undefined)),
        parts: [toPersistedCardPart(id, payload)],
      },
    };
  });
}

function boxPart(row: ThreadMessage) {
  const part = row.parts?.length === 1 ? row.parts[0] : undefined;
  return part?.type === "card" && part.card.kind === "box-item" ? { ...part, card: part.card } : null;
}

export function deliveredBoxItems(rows: readonly ThreadMessage[]): BoxItem[] {
  return rows.flatMap((row) => {
    const part = boxPart(row);
    return part && row.id === part.id ? [part.card.item] : [];
  });
}

/** Dismissed cards leave the display. A lesson can make its own cards actionable. */
export function visibleBoxRows(
  rows: ThreadMessage[],
  dismissed: ReadonlySet<string>,
  canFollow?: (item: BoxItem) => boolean,
): ThreadMessage[] {
  if (dismissed.size === 0 && !canFollow) return rows;
  return rows.flatMap((row) => {
    const part = boxPart(row);
    if (!part) return [row];
    const { item } = part.card;
    if (dismissed.has(item.id)) return [];
    if (!canFollow?.(item)) return [row];
    return [{ ...row, parts: [{ ...part, card: { ...part.card, canFollow: true } }] }];
  });
}

/** What a gesture on a box card asks for, or null for another card or an item gone from the box. */
export function boxCardGesture(
  cardId: string,
  action: { kind: string; op?: string },
  items: readonly BoxItem[],
): { kind: "follow" | "dismiss"; item: BoxItem } | null {
  const itemId = itemIdOfBoxCard(cardId);
  if (itemId === null || action.kind !== "mutate") return null;
  const item = items.find((one) => one.id === itemId);
  if (!item) return null;
  if (action.op === BOX_CARD_FOLLOW_OP) return { kind: "follow", item };
  if (action.op === BOX_CARD_DISMISS_OP) return { kind: "dismiss", item };
  return null;
}
