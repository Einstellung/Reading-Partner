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

import { BOX_CARD_DISMISS_OP, BOX_CARD_FOLLOW_OP, type BoxItemCard } from "../../../box/card";
import type { BoxItem } from "../../../box/types";
import { intakeIdOfItem } from "../../../reading/ingest/intake-box";
import { cardRow, messageToParts } from "../chat/chatParts";
import type { ThreadMessage } from "../chat/types";
import { staysUntilDecided } from "./box-jump";

/** The prefix a box card's id carries, so the host can tell its gestures apart. */
export const BOX_CARD_ID_PREFIX = "box:";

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
  const hiddenBoxes = new Set<string>();
  for (const item of items) {
    const intakeId = intakeIdOfItem(item);
    if (intakeId !== null && drawn.has(intakeId)) hiddenBoxes.add(item.boxId);
  }
  return items
    .filter((item) => !hiddenBoxes.has(item.boxId))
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
  if (items.length === 0) return messages as ThreadMessage[];
  let at = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user" && messages[i].readingHere) {
      at = i;
      break;
    }
  }
  if (at < 0) return messages as ThreadMessage[];
  const ts = messages[at].ts;
  const cards = [...items]
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .map((item) => cardRow(boxCardId(item.id), boxCardPayload(item, titles), ts));
  return [...messages.slice(0, at + 1), ...cards, ...messages.slice(at + 1)];
}

export interface BoxDelivery {
  /** The last real message at the time of the tap, including a reply in progress. */
  after: ThreadMessage | undefined;
  at: number;
  items: BoxItem[];
  titles: Readonly<Record<string, string>>;
}

/** Take the unread items that this conversation has not already received. */
export function boxDelivery(
  messages: readonly ThreadMessage[],
  items: readonly BoxItem[],
  titles: Readonly<Record<string, string>>,
  delivered: ReadonlySet<string>,
  at: number,
): BoxDelivery | null {
  const fresh = timelineItems(items, messages, true).filter((item) => !delivered.has(item.id));
  return fresh.length ? { after: messages[messages.length - 1], at, items: fresh, titles } : null;
}

/** Move existing box rows to their delivery position, which later messages can follow. */
export function withBoxDeliveries(
  rows: ThreadMessage[],
  deliveries: readonly BoxDelivery[],
  delivered: ReadonlySet<string>,
  dismissed: ReadonlySet<string>,
): ThreadMessage[] {
  if (deliveries.length === 0) return rows;
  const visible = rows.filter((row) => {
    const part = row.parts?.length === 1 ? row.parts[0] : undefined;
    return part?.type !== "card" || part.card.kind !== "box-item" || !delivered.has(part.card.item.id);
  });
  const insertions = new Map<number, ThreadMessage[]>();
  for (const delivery of deliveries) {
    let insert = delivery.after ? visible.lastIndexOf(delivery.after) + 1 : 0;
    if (insert === 0 && delivery.after) {
      const { role, ts } = delivery.after;
      // Streaming replaces row objects as the text grows. Match the message again
      // without depending on its current text or streaming status.
      for (let i = visible.length - 1; i >= 0; i--) {
        if (visible[i].role !== role || visible[i].ts !== ts) continue;
        insert = i + 1;
        break;
      }
    }
    if (insert === 0) {
      const later = visible.findIndex((row) => row.ts > delivery.at);
      insert = later < 0 ? visible.length : later;
    }
    const cards = insertions.get(insert) ?? [];
    for (const item of delivery.items) {
      if (!dismissed.has(item.id)) {
        cards.push(cardRow(boxCardId(item.id), boxCardPayload(item, delivery.titles), delivery.at));
      }
    }
    insertions.set(insert, cards);
  }
  const out: ThreadMessage[] = [];
  for (const [index, row] of visible.entries()) {
    out.push(...(insertions.get(index) ?? []), row);
  }
  out.push(...(insertions.get(visible.length) ?? []));
  return out;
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
