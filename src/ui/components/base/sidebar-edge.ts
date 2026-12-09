// Where the tablet/desktop sidebar ends, for what stands over the column beside
// it: Lumen at the top centre and his door conversation (companion/LumenTop.tsx,
// DoorChat.tsx). Both are drawn outside the column, over the whole shell, so
// the sidebar publishes its right edge as a property on the root and they read
// it in CSS. No sidebar (the reader, the phone) leaves the property unset, and
// everything falls back to the whole width.

import { useLayoutEffect, type RefObject } from "react";

import { SHEET_INSET } from "./shell-sheet";

export const SIDEBAR_EDGE_PROPERTY = "--shell-sidebar-right";

/** The sidebar's right edge in viewport px, or `fallback` where there is none. */
export function sidebarEdge(fallback = "0px"): string {
	return `var(${SIDEBAR_EDGE_PROPERTY}, ${fallback})`;
}

/**
 * The centre line of the column beside the sidebar, which is the sheet's when
 * one is drawn (shell-sheet.ts); the viewport's centre without a sidebar.
 */
export const COLUMN_CENTRE = `calc((${sidebarEdge()} + 100vw - ${SHEET_INSET}) / 2)`;

// The mounted sidebar's publisher, for a change that has to read the new edge
// in the same task it changed the width in (base/shell-motion.ts): the
// ResizeObserver only reports it at the next rendering step.
let publishNow: (() => void) | null = null;

/** Publish the mounted sidebar's edge at once; nothing when none is mounted. */
export function publishSidebarEdge(): void {
	publishNow?.();
}

/**
 * Publish the element's right edge while it is mounted. Once per change of
 * its size, not per frame: the sidebar changes width in one step
 * (base/shell-sidebar.ts), so the observer fires once per toggle.
 */
export function useSidebarEdge(ref: RefObject<HTMLElement | null>): void {
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const root = document.documentElement;
		const publish = () => {
			const value = `${Math.round(el.getBoundingClientRect().right)}px`;
			if (root.style.getPropertyValue(SIDEBAR_EDGE_PROPERTY) !== value) root.style.setProperty(SIDEBAR_EDGE_PROPERTY, value);
		};
		publish();
		publishNow = publish;
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publish);
		observer?.observe(el);
		window.addEventListener("resize", publish);
		return () => {
			if (publishNow === publish) publishNow = null;
			observer?.disconnect();
			window.removeEventListener("resize", publish);
			root.style.removeProperty(SIDEBAR_EDGE_PROPERTY);
		};
	}, [ref]);
}
