// Lumen at the top of the screen (2026-12 redesign): portrait stages, taps
// and Escape. LumenTop.tsx draws the stages.
//
// On the phone the call opens with a circle. The first spoken answer brings
// up the bust and the conversation until the call ends. The iPad and desktop
// keep the small head, the conversation's own page and the whole screen.

import type { SessionPhase } from "../../../soul/voice/voice-session";
import type { ThreadMessage } from "../chat/types";

export type PhoneStage = "idle" | "circle" | "bust";
export type WideStage = "small" | "page" | "full";
export type ReaderChatPage = "lesson" | "thread";

export function phoneStage(previous: PhoneStage, phase: SessionPhase): PhoneStage {
	if (phase === "idle") return "idle";
	return phase === "speaking" || previous === "bust" ? "bust" : "circle";
}

/** The opening circle leaves the page in view, with only the new speech and delivered cards over it. */
export function phoneCircleRows(rows: ThreadMessage[], startedAt: number): ThreadMessage[] {
	return rows.filter((row) => row.ts >= startedAt && (
		(row.role === "user" && row.voice) || row.parts?.some((part) => part.type === "card")
	));
}

/** The wide stage, from what the shell has up. */
export function wideStage(full: boolean, pageUp: boolean): WideStage {
	if (full) return "full";
	return pageUp ? "page" : "small";
}

/**
 * What a tap on Lumen does.
 * - `chat-tap`: show unread box cards or focus the open conversation's composer.
 * - `reader-tap`: the book's lesson (reading/session/lesson-entry.ts openLessonDoor).
 * - `open-door`: Lumen's own conversation, when no book is open.
 */
export type LumenTap = "chat-tap" | "reader-tap" | "open-door" | "none";

export function phoneTap(live: boolean, inReader: boolean, chatOpen: boolean): LumenTap {
	if (live || chatOpen) return "chat-tap";
	return inReader ? "reader-tap" : "open-door";
}

export function wideTap(inReader: boolean, stage: WideStage): LumenTap {
	if (stage === "full") return "none";
	if (stage === "page") return "chat-tap";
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
 * On iPad and desktop the reader bar stays up over the book's conversation.
 * The door page, shelf and Settings have room for the name under the avatar.
 */
export type WideForm = "free" | "bar" | "full";

export function wideForm(stage: WideStage, readerBar: boolean): WideForm {
	if (stage === "full") return "full";
	return readerBar ? "bar" : "free";
}

/** A book opens its conversation first. A conversation can fill the screen. */
export function canExpandWideCall(live: boolean, stage: WideStage, form: WideForm): boolean {
	return live && (stage === "page" || (stage === "small" && form === "bar"));
}

export const COMPACT_HEAD_PX = 28;
export const BAR_HEIGHT_PX = 44;
export const BAR_HEAD_TOP_PX = (BAR_HEIGHT_PX - COMPACT_HEAD_PX) / 2;
export const AVATAR_PX = 36;

/** The avatar row and name pill, followed by the page's content. */
export const FREE_ROOM_PX = 76;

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
