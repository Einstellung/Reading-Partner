// The phone lecture's chrome (PhoneAudiobookStage.tsx), as the phone reader's
// (docs/82): the screen is the lecture alone until a tap on it brings the bars,
// and another tap or a drag puts them away. Nothing here touches React, so the
// rules are tested on their own.

import type { PrefStore } from "../../base/pref-store";

export type PhoneAudiobookSheetTab = "acts" | "board";

/**
 * Whether the bars stay up whatever the reader taps: a lecture that is not
 * speaking has nothing to be immersed in, a question in progress needs its
 * controls, and an open sheet is reached from them.
 */
export function chromePinned(state: { playing: boolean; qaOpen: boolean; sheetOpen: boolean }): boolean {
  return !state.playing || state.qaOpen || state.sheetOpen;
}

// What a tap on the lecture leaves to the thing it landed on rather than
// toggling the bars.
const OWN_TAP = "button, a, input, textarea, select, label, form, [role='button'], [data-own-tap]";

/** Whether a tap that landed on `target` is a tap on the lecture itself. */
export function isChromeTap(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return true;
  return (target as Element).closest(OWN_TAP) === null;
}

// How far a finger has to travel before the touch is a drag, not a tap.
export const DRAG_SLOP_PX = 10;

export function isDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) > DRAG_SLOP_PX || Math.abs(dy) > DRAG_SLOP_PX;
}

const RATES = [1, 1.2, 1.5] as const;

/** The next playback rate on the bar's single rate key: 1.0x, 1.2x, 1.5x, round. */
export function nextRate(rate: number): (typeof RATES)[number] {
  const at = RATES.findIndex((r) => Math.abs(r - rate) < 0.01);
  return RATES[(at + 1) % RATES.length];
}

/**
 * The board hint: a line over the lecture when narration reaches a board card
 * it has not reached before in this sitting. The first card met is not news —
 * it is the one the lecture opened on — so it only primes the record.
 */
export interface BoardHintState {
  seen: ReadonlySet<string>;
  primed: boolean;
  hint: string | null;
}

export const NO_BOARD_HINT: BoardHintState = { seen: new Set(), primed: false, hint: null };

export function observeBoardCard(state: BoardHintState, cardId: string | undefined): BoardHintState {
  if (!cardId || state.seen.has(cardId)) return state;
  const seen = new Set(state.seen);
  seen.add(cardId);
  return { seen, primed: true, hint: state.primed ? cardId : state.hint };
}

export function clearBoardHint(state: BoardHintState): BoardHintState {
  return state.hint === null ? state : { ...state, hint: null };
}

export const AUDIOBOOK_TAP_HINT_KEY = "phone-audiobook-tap-hint";

/**
 * Whether the "tap for controls" line is still owed on this device, marked said
 * on the way. A storage that refuses says it every time rather than never.
 */
export function takeAudiobookTapHint(store: PrefStore | null): boolean {
  try {
    if (store?.getItem(AUDIOBOOK_TAP_HINT_KEY) === "1") return false;
    store?.setItem(AUDIOBOOK_TAP_HINT_KEY, "1");
  } catch {
    // Said this once; it may be said again.
  }
  return true;
}
