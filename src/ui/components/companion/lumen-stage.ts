// Lumen at the top of the screen (2026-12 redesign): what a tap, a drag, the
// call key and Escape mean at each size the call can be drawn at. No React;
// LumenTop.tsx draws whatever this says.
//
// The phone has four sizes in a call: small at the top, a 130px circle, the
// top half with the transcript under it, and the whole screen. The iPad and
// the desktop have three: small at the top, the conversation's own full page
// (the reader's chat-main, or the door conversation), and the whole screen.
// The page is the shell's, so the wide stage is read off whether a page is up
// and whether Lumen fills the screen, not held here.

export type PhoneStage = "small" | "mid" | "half" | "full";
export type WideStage = "small" | "page" | "full";
export type ReaderChatPage = "lesson" | "thread";

export const PHONE_STAGES: readonly PhoneStage[] = ["small", "mid", "half", "full"];

/** A tap on the avatar grows the phone call one size; the whole screen is the last. */
export function growPhone(stage: PhoneStage): PhoneStage {
	return PHONE_STAGES[Math.min(PHONE_STAGES.indexOf(stage) + 1, PHONE_STAGES.length - 1)];
}

/** The shrink button: one size back. */
export function shrinkPhone(stage: PhoneStage): PhoneStage {
	return PHONE_STAGES[Math.max(PHONE_STAGES.indexOf(stage) - 1, 0)];
}

/** How far a drag on the grip travels for one size. */
export const DRAG_STEP_PX = 80;
/** Shorter than this and the grip was tapped, not dragged. */
export const DRAG_SLOP_PX = 12;

/**
 * Where a drag on the grip lands: down grows, up shrinks, one size per
 * DRAG_STEP_PX past the slop, clamped at both ends.
 */
export function stageAfterDrag(stage: PhoneStage, dy: number): PhoneStage {
	if (Math.abs(dy) < DRAG_SLOP_PX) return stage;
	const steps = Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / DRAG_STEP_PX));
	const at = Math.min(Math.max(PHONE_STAGES.indexOf(stage) + steps, 0), PHONE_STAGES.length - 1);
	return PHONE_STAGES[at];
}

/** The wide stage, from what the shell has up. */
export function wideStage(full: boolean, pageUp: boolean): WideStage {
	if (full) return "full";
	return pageUp ? "page" : "small";
}

/**
 * What a tap on Lumen does.
 * - `reader-tap`: the book's lesson (reading/session/lesson-entry.ts openLessonDoor).
 * - `open-door`: Lumen's own conversation, when no book is open.
 * - `grow` / `enter-full`: the call gets bigger.
 */
export type LumenTap = "reader-tap" | "open-door" | "grow" | "enter-full" | "none";

export function phoneTap(live: boolean, inReader: boolean, stage: PhoneStage): LumenTap {
	if (!live) return inReader ? "reader-tap" : "open-door";
	return stage === "full" ? "none" : "grow";
}

export function wideTap(
	live: boolean,
	inReader: boolean,
	stage: WideStage,
	page: ReaderChatPage | "door" | undefined,
): LumenTap {
	if (stage === "full") return "none";
	// A mark's chat page still leads to the book's lesson.
	if (stage === "page" && page !== "thread") return live ? "enter-full" : "none";
	return inReader ? "reader-tap" : "open-door";
}

/**
 * Escape, one size at a time: the whole screen back to the page, the door's
 * page closed. The reader's own page is the shell's Escape (reader/escape.ts),
 * so null leaves the key to it.
 */
export function escapeStep(full: boolean, doorUp: boolean): "exit-full" | "close-door" | null {
	if (full) return "exit-full";
	if (doorUp) return "close-door";
	return null;
}

/** How long 「记到 X」 stays on the pill after the call starts or the conversation changes. */
export const FILED_MS = 2000;

/** The pill's second line: nothing outside a call, where it files for a moment, then that a call is up. */
export type PillLine = { kind: "none" } | { kind: "filed"; place: string } | { kind: "in-call" };

export function pillLine(live: boolean, filing: boolean, place: string): PillLine {
	if (!live) return { kind: "none" };
	return filing ? { kind: "filed", place } : { kind: "in-call" };
}

/**
 * How Lumen stands on the iPad and the desktop. `free` hangs at the top of a
 * screen with no bar (the shelf, a topic, Settings): a large head and the pill
 * under it, with the screen moved down to make room (FREE_ROOM_PX). `bar` sits
 * in a 44px top bar, the reader's or a conversation page's: a small head with
 * a one-line pill beside it, both inside the bar. `full` is the whole screen.
 */
export type WideForm = "free" | "bar" | "full";

export function wideForm(stage: WideStage, inReader: boolean): WideForm {
	if (stage === "full") return "full";
	return stage === "page" || inReader ? "bar" : "free";
}

/** The head's size and top edge in each wide form short of the whole screen, in px. */
export const WIDE_HEAD_PX: Record<"free" | "bar", { size: number; top: number }> = {
	free: { size: 56, top: 6 },
	bar: { size: 30, top: 7 },
};

/**
 * The room a screen with no bar keeps clear at its top for Lumen standing free:
 * the head, the two-line pill under it (34px) and a margin.
 */
export const FREE_ROOM_PX = WIDE_HEAD_PX.free.top + WIDE_HEAD_PX.free.size + 2 + 34 + 6;

/** Whether the screen under Lumen keeps FREE_ROOM_PX clear: wide, drawn, off the book. */
export function keepsFreeRoom(phone: boolean, drawn: boolean, inReader: boolean): boolean {
	return !phone && drawn && !inReader;
}

/**
 * The last way the reader moved through the page, for the head's focus ring:
 * after a pointer press, the ring that Escape's hand-back of focus would draw
 * is noise; after Tab the reader is on the keyboard and needs it. Other keys
 * (Escape, Enter) leave it as it was.
 */
export type Modality = "pointer" | "keyboard";

export function modalityAfter(now: Modality, event: { type: "pointerdown" } | { type: "keydown"; key: string }): Modality {
	if (event.type === "pointerdown") return "pointer";
	return event.key === "Tab" ? "keyboard" : now;
}
