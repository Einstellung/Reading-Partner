// A box item as a card in the companion's conversation (docs/68, 2026-10-15). The
// program puts it there as a card. A delivered card keeps the item as it was
// at delivery, so reopening the conversation restores the same card.

import type { BoxItem } from "./types";

export interface BoxItemCard {
  kind: "box-item";
  item: BoxItem;
  /** The shelf's name for the book the item came from, when it came from one. */
  bookTitle: string | null;
  /** Stays until the reader decides (a link intake): no swipe, no ×. */
  pinned: boolean;
  /** Set by the surface when the card can uncover the current lesson passage. */
  canFollow?: boolean;
}

/** The card's gestures, as the host hears them (CardAction `mutate` ops). */
export const BOX_CARD_FOLLOW_OP = "box-follow";
export const BOX_CARD_DISMISS_OP = "box-dismiss";

export const BOX_CARD_ID_PREFIX = "box:";
