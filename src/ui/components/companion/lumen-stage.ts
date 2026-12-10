// Lumen at the top of the screen (2026-12 redesign): taps and Escape.
// LumenTop.tsx draws him.
//
// A call grows the head into a haloed circle on the phone and off the book on
// iPad and desktop. A tap opens the call's conversation under him. The phone
// also has a half-screen card, while iPad and desktop have a full-screen stage
// and keep the head inside the reader bar over the book, a quarter larger in a
// small halo for the call (call-screen-layout.ts barCallLayout).

export type WideStage = "small" | "page" | "full";
export type ReaderChatPage = "lesson" | "thread";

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
 * - `open-call`: the call's conversation, over the page, with the box's cards.
 */
export type LumenTap = "chat-tap" | "reader-tap" | "open-door" | "open-call" | "none";

export function callCircleTap(live: boolean, inReader: boolean, chatOpen: boolean): LumenTap {
	if (chatOpen) return "chat-tap";
	if (live) return "open-call";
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

/**
 * On iPad and desktop the reader bar stays up over the book's conversation.
 * The door page, shelf and Settings have room for the name under the avatar.
 */
export type WideForm = "free" | "bar" | "full";

export function wideForm(stage: WideStage, readerBar: boolean): WideForm {
	if (stage === "full") return "full";
	return readerBar ? "bar" : "free";
}

/** The free-standing head has room to grow on the shell's sheet, clear of the book. */
export function wideUsesCallCircle(inReader: boolean, stage: WideStage): boolean {
	return !inReader && stage !== "full";
}

/** A book opens its conversation first. A conversation can fill the screen. */
export function canExpandWideCall(live: boolean, stage: WideStage, form: WideForm): boolean {
	return live && (stage === "page" || (stage === "small" && form === "bar"));
}

export const COMPACT_HEAD_PX = 28;
/**
 * The reader bar's band: `h-14` in reader/use-reader-chrome.ts readerChromeClass.
 * The capsules are centred in it, so the head is too; at 44 the head sat 6px
 * above the capsules' centre line.
 */
export const BAR_HEIGHT_PX = 56;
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
