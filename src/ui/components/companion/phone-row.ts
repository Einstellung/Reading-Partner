// Lumen's row at the top of the phone (2026-12 redesign): the screen's own left
// button, Lumen in the middle and the call key at the right share one row, and
// the screen's title and content start under it.
//
// Who draws the row on each screen, when the reading screen wants Lumen up, and
// the two values the shell, the reader and LumenTop share without importing one
// another: whether Lumen stands at the top and whether a call is up (published
// by LumenTop), and whether the reading screen has its bars or its lesson up
// (published by PhoneReader).

import { createContext, useContext, useSyncExternalStore } from "react";

import type { PhoneStage } from "./lumen-stage";

/** The row's height under the safe area: the head's touch target and its name pill. */
export const PHONE_ROW_PX = 66;

export const PHONE_TOUCH_PX = 44;
export const PHONE_SMALL_HEAD_PX = 30;

/** The call key's top: a 44px key centred in the row. */
export const PHONE_KEY_TOP_PX = (PHONE_ROW_PX - PHONE_TOUCH_PX) / 2;
export const PHONE_KEY_EDGE_PX = 10;

// The pill's border and padding sit around the two keys, with a gap between them.
const PILL_FRAME_PX = 5;
const PILL_GAP_PX = 4;
export const PHONE_CALL_PILL_TOP_PX = PHONE_KEY_TOP_PX - PILL_FRAME_PX;
export const PHONE_CALL_PILL_BOTTOM_PX = PHONE_KEY_TOP_PX + 2 * PHONE_TOUCH_PX + PILL_GAP_PX + PILL_FRAME_PX;
export const PHONE_CALL_PILL_CLEAR_PX = PHONE_KEY_EDGE_PX + PHONE_TOUCH_PX + 2 * PILL_FRAME_PX + 8;

/**
 * How a screen makes room for the row: "own" screens draw it as the first row
 * of their header (the shelf), "inset" screens start under a row the shell
 * draws (home, meals), and "none" have no row (the book and the PDF lesson,
 * which handle Lumen themselves).
 */
export type RowUse = "own" | "inset" | "none";

export function phoneRowUse(kind: string, lumenAtTop: boolean): RowUse {
	// Home always holds the Settings entry in the same spot.
	if (kind === "home") return "inset";
	if (!lumenAtTop) return "none";
	if (kind === "reader" || kind === "lesson") return "none";
	if (kind === "library" || kind === "topic") return "own";
	return "inset";
}

export interface PhoneHeadInput {
	inReader: boolean;
	/** The reading screen has its bars or its lesson up. */
	readerWants: boolean;
	live: boolean;
	stage: PhoneStage;
}

/** Over a book Lumen goes away with the bars, and stays (small) for a call. */
export function phoneHeadShown({ inReader, readerWants, live }: PhoneHeadInput): boolean {
	if (!inReader) return true;
	return readerWants || live;
}

/**
 * The call key, and in a call its pill. Over a book with the bars away a small
 * call is voice only: the pill comes back with the bars or once he is grown.
 */
export function phoneKeyShown({ inReader, readerWants, live, stage }: PhoneHeadInput): boolean {
	if (!inReader) return true;
	if (readerWants) return true;
	return live && stage !== "small";
}

/** The page moves under the row for a call, so the row covers no line of it. */
export function readerTopInset(live: boolean, lumenAtTop: boolean): number {
	return live && lumenAtTop ? PHONE_ROW_PX : 0;
}

// --- shared values -------------------------------------------------------

interface Value<T> {
	get: () => T;
	set: (next: T) => void;
	subscribe: (listener: () => void) => () => void;
}

function value<T>(initial: T, same: (a: T, b: T) => boolean = Object.is): Value<T> {
	let now = initial;
	const listeners = new Set<() => void>();
	return {
		get: () => now,
		set: (next) => {
			if (same(now, next)) return;
			now = next;
			for (const listener of [...listeners]) listener();
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

export interface PhoneLumenState {
	/** Lumen is drawn at the top (shown, or a call holds him up). */
	atTop: boolean;
	live: boolean;
}

const IDLE: PhoneLumenState = { atTop: false, live: false };
export const phoneLumen = value<PhoneLumenState>(IDLE, (a, b) => a.atTop === b.atTop && a.live === b.live);
export const readerWantsLumen = value(false);

export function usePhoneLumen(): PhoneLumenState {
	return useSyncExternalStore(phoneLumen.subscribe, phoneLumen.get);
}

export function useReaderWantsLumen(): boolean {
	return useSyncExternalStore(readerWantsLumen.subscribe, readerWantsLumen.get);
}

/** The shelf header draws Lumen's row as its first row when this is true. */
export const LumenRowContext = createContext(false);

export function useLumenRow(): boolean {
	return useContext(LumenRowContext);
}
