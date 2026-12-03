// Lumen's row at the top of the phone (2026-12 redesign): the screen's own left
// button, Lumen in the middle and the call key at the right share one row, and
// the screen's title and content start under it. In a call his circle or card
// stands over the screen, as Muse's does: the screen keeps its place and
// scrolls under him.
//
// Who draws the row on each screen, when the reading screen wants Lumen up, and
// the two values the shell, the reader and LumenTop share without importing one
// another: whether Lumen stands at the top and whether a call is up (published
// by LumenTop), and whether the reading screen has its bars or its lesson up
// (published by PhoneReader).

import { createContext, useContext, useSyncExternalStore } from "react";

/** The row holds the avatar and its two-line name pill. */
export const PHONE_ROW_PX = 80;

export const PHONE_TOUCH_PX = 44;

/** The call key's top: a 44px key centred in the row. */
export const PHONE_KEY_TOP_PX = (PHONE_ROW_PX - PHONE_TOUCH_PX) / 2;
export const PHONE_KEY_EDGE_PX = 12;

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

/**
 * Whether the shell's row holds the screen's way back in its left slot. Every
 * screen under the shell's row but home (whose slot is Settings) leaves by it,
 * so the screen draws no header row of its own under Lumen's.
 */
export function phoneRowBack(kind: string, use: RowUse): boolean {
	return use === "inset" && kind !== "home";
}

export interface PhoneHeadInput {
	inReader: boolean;
	/** The reading screen has its bars or its lesson up. */
	readerWants: boolean;
	live: boolean;
}

/** Over a book the row follows the bars and stays reachable during a call. */
export function phoneHeadShown({ inReader, readerWants, live }: PhoneHeadInput): boolean {
	if (!inReader) return true;
	return readerWants || live;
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
	/** The call's card stands over the screen itself: the screen's corner key rises over it, as Muse's menu key does. */
	card: boolean;
}

const IDLE: PhoneLumenState = { atTop: false, live: false, card: false };
export const phoneLumen = value<PhoneLumenState>(IDLE, (a, b) => a.atTop === b.atTop && a.live === b.live && a.card === b.card);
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

/** The shell's row holds this screen's back key (phoneRowBack): the screen draws no header row. */
export const RowBackContext = createContext(false);

export function useRowBack(): boolean {
	return useContext(RowBackContext);
}
