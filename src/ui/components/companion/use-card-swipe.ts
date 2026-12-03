// A swipe up on the phone call's card collapses it to the circle (the grab
// handle's promise). The handlers sit on Lumen's layer and catch the presses
// that bubble up from the card and from Lumen himself; a press that turned
// into a swipe swallows the click it would otherwise end in, so the swipe does
// not also open the conversation.

import { useMemo, useRef, type MouseEvent, type PointerEvent } from "react";
import { swipeCollapses } from "./call-screen-layout";

export interface CardSwipe {
	down(event: PointerEvent): void;
	up(event: PointerEvent): void;
	cancel(): void;
	click(event: MouseEvent): void;
}

export function useCardSwipe(onCollapse: () => void): CardSwipe {
	const start = useRef<{ id: number; x: number; y: number } | null>(null);
	const swallow = useRef(false);
	const collapse = useRef(onCollapse);
	collapse.current = onCollapse;
	return useMemo(() => ({
		down(event) {
			start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
			swallow.current = false;
			// Touch already captures to the pressed element; a mouse needs it to see its own release.
			if (event.target instanceof Element && event.pointerType === "mouse") event.target.setPointerCapture(event.pointerId);
		},
		up(event) {
			const from = start.current;
			start.current = null;
			if (!from || from.id !== event.pointerId) return;
			if (!swipeCollapses(event.clientX - from.x, event.clientY - from.y)) return;
			swallow.current = true;
			collapse.current();
		},
		cancel() {
			start.current = null;
		},
		click(event) {
			if (!swallow.current) return;
			swallow.current = false;
			event.preventDefault();
			event.stopPropagation();
		},
	}), []);
}
