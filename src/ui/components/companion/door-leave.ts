// The sidebar beside Lumen's door conversation (iPad, desktop): a press on one
// of its rows leaves the conversation the way closing it does, so the turn
// keeps running (docs/68). Lumen holds the door (use-lumen-box.ts) and
// registers its close here; the shell calls it from the sidebar.

let closer: (() => void) | null = null;

export function registerDoorCloser(close: () => void): () => void {
	closer = close;
	return () => {
		if (closer === close) closer = null;
	};
}

/** Close the door conversation, if one is open. */
export function leaveDoor(): void {
	closer?.();
}
