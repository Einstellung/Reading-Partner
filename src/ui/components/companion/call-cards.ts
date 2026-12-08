// The results open on screen during a call (docs/companion/136 "落盒"): every
// result that comes back is opened while it is read, two back at once are both
// open, and opening one already open keeps its place.

import type { FrontCard } from "../../../soul/voice/front/cascade";

export function withCard(cards: readonly FrontCard[], card: FrontCard): FrontCard[] {
  const at = cards.findIndex((c) => c.number === card.number);
  if (at < 0) return [...cards, card];
  const next = [...cards];
  next[at] = card;
  return next;
}

export function withoutCard(cards: readonly FrontCard[], number: number): FrontCard[] {
  return cards.filter((c) => c.number !== number);
}
