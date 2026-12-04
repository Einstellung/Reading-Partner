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

/** Publish the element's right edge while it is mounted. */
export function useSidebarEdge(ref: RefObject<HTMLElement | null>): void {
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const root = document.documentElement;
		const publish = () => root.style.setProperty(SIDEBAR_EDGE_PROPERTY, `${Math.round(el.getBoundingClientRect().right)}px`);
		publish();
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publish);
		observer?.observe(el);
		window.addEventListener("resize", publish);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", publish);
			root.style.removeProperty(SIDEBAR_EDGE_PROPERTY);
		};
	}, [ref]);
}
