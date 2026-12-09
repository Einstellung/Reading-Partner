// Whether this render ends the transcript's opening. Initial history and the
// first answer to an existing turn still count as opening: after a restart
// the runtime can take a moment to find the turn and draw its rows.

import type { ThreadMessage } from './types';

export interface ListSnapshot {
	key: unknown;
	// Rows are new objects when they change and the same object when they do not
	// (MessageList memoizes on that), so identity says which rows are new.
	rows: readonly ThreadMessage[];
}

export function conversationChanged(prev: ListSnapshot | null, key: unknown, messages: readonly ThreadMessage[]): boolean {
	if (!prev || prev.key !== key) return false;
	const before = prev.rows;
	if (before.length === messages.length && before.every((m, i) => m === messages[i])) return false;
	const last = before[before.length - 1];
	const initialAnswer =
		last?.role === 'user' &&
		!last.voice &&
		!last.queued &&
		messages.length > before.length &&
		before.every((m, i) => messages[i].role === m.role && messages[i].ts === m.ts) &&
		messages.slice(before.length).every((m) => m.role !== 'user' && !m.voice);
	return !initialAnswer;
}

/**
 * Whether the reader just sent a new typed/submitted message into this thread
 * so the transcript should snap back to the bottom and follow the incoming reply.
 */
export function userSentMessage(
	prev: ListSnapshot | null,
	key: unknown,
	messages: readonly ThreadMessage[],
): boolean {
	if (!prev || prev.key !== key) return false;
	return messages.some(
		(m) =>
			m.role === 'user' &&
			!m.voice &&
			!prev.rows.some((r) => r.role === 'user' && r.ts === m.ts),
	);
}
