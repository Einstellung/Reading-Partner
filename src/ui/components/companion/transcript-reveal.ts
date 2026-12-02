// The call's transcript as it is drawn at the bigger sizes (lumen-stage.ts):
// each line comes in character by character, the newest character grey, both
// sides alike. No React; CallTranscript.tsx draws it.

import { INTERRUPTED_MARK } from "../../../soul/voice/voice-session";
import type { ThreadMessage } from "../chat/types";

/** Characters a second a new line is drawn at. */
export const REVEAL_CPS = 14;

export interface Revealed {
	/** Drawn in the line's own colour. */
	done: string;
	/** The last character drawn so far, grey; empty once the line is whole. */
	tail: string;
	complete: boolean;
}

/** How much of `text` is drawn `elapsedMs` after it arrived. Whole characters, so a surrogate pair is never split. */
export function revealSplit(text: string, elapsedMs: number, cps: number = REVEAL_CPS): Revealed {
	const chars = Array.from(text);
	const shown = Math.floor((Math.max(0, elapsedMs) * cps) / 1000) + 1;
	if (shown >= chars.length) return { done: text, tail: "", complete: true };
	return { done: chars.slice(0, shown - 1).join(""), tail: chars[shown - 1], complete: false };
}

export interface TranscriptLine {
	key: string;
	who: "reader" | "lumen";
	text: string;
}

// The final note is written for the model when a spoken reply is cut off.
const INTERRUPTION_NOTE = `\n${INTERRUPTED_MARK}`;

/** The last `limit` spoken or typed lines of a conversation, cards and empty rows left out. */
export function transcriptLines(messages: readonly ThreadMessage[], limit = 8): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	messages.forEach((message, index) => {
		const raw = message.text.trim();
		const text = message.role === "ai" && raw.endsWith(INTERRUPTION_NOTE)
			? raw.slice(0, -INTERRUPTION_NOTE.length).trimEnd()
			: raw;
		if (!text) return;
		lines.push({
			key: message.id ?? `${message.ts}:${index}`,
			who: message.role === "user" ? "reader" : "lumen",
			text,
		});
	});
	return lines.slice(-limit);
}
