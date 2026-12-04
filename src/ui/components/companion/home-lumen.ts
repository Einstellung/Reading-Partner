// Lumen on Today (the home's hero), minus React: on the home page he leaves the
// top row and peeks out from behind the cover of the book being read, with the
// newest box card's question in a speech bubble. Everywhere else, and on the
// home while a call or his conversation is up, he stands at the top centre.
//
// The hero owns the two places he is drawn into (its layout decides where they
// are); LumenTop owns him, the box and the call, and draws into them.

import { useCallback, useMemo, useState } from "react";
import type { BoxItem } from "../../../box/types";
import { boxCover } from "./box-cards";

/** Where the hero puts him and his bubble. */
export interface HomeLumenSlots {
  lumen: HTMLElement;
  bubble: HTMLElement;
}

/** The bubble's line: the question on the newest card in the box; none with an empty box. */
export function homeBubbleLine(items: readonly BoxItem[]): string | null {
  let newest: BoxItem | null = null;
  for (const item of items) if (!newest || item.createdAt > newest.createdAt) newest = item;
  return newest ? boxCover(newest) : null;
}

/**
 * Whether he stands in the hero rather than at the top centre: the hero is on
 * screen, and nothing he does at the top is going on. A call (the circle as
 * designed), his conversation at the door and the phone call's conversation all
 * put him back at the top, so he is never drawn twice.
 */
export function lumenAtHome(state: { slots: boolean; live: boolean; doorOpen: boolean; callChatOpen: boolean }): boolean {
  return state.slots && !state.live && !state.doorOpen && !state.callChatOpen;
}

/** The hero's two slots as callback refs, and both elements once both are mounted. */
export function useHomeLumenSlots(): {
  slots: HomeLumenSlots | null;
  lumenRef: (el: HTMLElement | null) => void;
  bubbleRef: (el: HTMLElement | null) => void;
} {
  const [lumen, setLumen] = useState<HTMLElement | null>(null);
  const [bubble, setBubble] = useState<HTMLElement | null>(null);
  const lumenRef = useCallback((el: HTMLElement | null) => setLumen(el), []);
  const bubbleRef = useCallback((el: HTMLElement | null) => setBubble(el), []);
  const slots = useMemo(() => (lumen && bubble ? { lumen, bubble } : null), [lumen, bubble]);
  return { slots, lumenRef, bubbleRef };
}
