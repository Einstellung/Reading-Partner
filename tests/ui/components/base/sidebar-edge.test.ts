import { describe, expect, test } from "bun:test";

import { COLUMN_CENTRE, SIDEBAR_EDGE_PROPERTY, sidebarEdge } from "../../../../src/ui/components/base/sidebar-edge";

describe("sidebar-edge", () => {
	test("without a sidebar the edge falls back to the window's left", () => {
		expect(sidebarEdge()).toBe(`var(${SIDEBAR_EDGE_PROPERTY}, 0px)`);
		expect(sidebarEdge("50px")).toBe(`var(${SIDEBAR_EDGE_PROPERTY}, 50px)`);
	});

	test("the column's centre is halfway between the sidebar's edge and the sheet's right edge", () => {
		expect(COLUMN_CENTRE).toBe(`calc((var(${SIDEBAR_EDGE_PROPERTY}, 0px) + 100vw - var(--shell-sheet-inset, 0px)) / 2)`);
	});
});
