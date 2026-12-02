// What a tap on Lumen does while a book is open. Lumen is drawn by the shell and
// the book's conversation belongs to the reader screen, so the reader says here
// what the tap opens: the desktop and iPad register the book's full-page
// conversation, the phone's EPUB reader its lesson sheet. One handler at a
// time; the one registered last wins and a stale unregister leaves it alone.
//
// The lesson ("带着段落进课堂") replaces what is registered, not this module.

type ReaderTap = () => void;

let handler: ReaderTap | null = null;

/** Register what a tap on Lumen opens in the reader; the return unregisters it. */
export function onLumenTapInReader(tap: ReaderTap): () => void {
	handler = tap;
	return () => {
		if (handler === tap) handler = null;
	};
}

/** Run the reader's handler. False when no reader registered one, and the tap falls back to Lumen's own conversation. */
export function lumenTapInReader(): boolean {
	if (!handler) return false;
	handler();
	return true;
}
