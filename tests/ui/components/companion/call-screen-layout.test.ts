import { describe, expect, test } from "bun:test";
import { PHONE_ART_INSET_PX, phoneCallLayout, wideCallLayout } from "../../../../src/ui/components/companion/call-screen-layout";
import { PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "../../../../src/ui/components/companion/phone-row";

describe("call layouts", () => {
	const artSide = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
	const paint = (layout: ReturnType<typeof phoneCallLayout>) => {
		const artTop = PHONE_KEY_TOP_PX + layout.dy - PHONE_ART_INSET_PX * layout.scale;
		return {
			top: artTop + 45 / 512 * artSide * layout.scale,
			bottom: artTop + 474 / 512 * artSide * layout.scale,
			width: (415 - 96) / 512 * artSide * layout.scale,
		};
	};

	test("outside a call the head stays the idle avatar", () => {
		const idle = phoneCallLayout(false, 393);
		expect(idle).toMatchObject({ scale: 1, dy: 0, room: PHONE_ROW_PX });
	});

	test("in a call the circle is about 40% of the width, level with the corner keys", () => {
		for (const width of [375, 393, 430]) {
			const call = phoneCallLayout(true, width);
			expect(call.circle / width).toBeGreaterThan(0.38);
			expect(call.circle / width).toBeLessThan(0.42);
			expect(call.circleTop).toBe(PHONE_KEY_TOP_PX);
		}
	});

	test("the whole character sits centred inside the halo", () => {
		for (const width of [375, 393, 430]) {
			const call = phoneCallLayout(true, width);
			const art = paint(call);
			expect(art.top).toBeGreaterThan(call.circleTop);
			expect(art.bottom).toBeLessThan(call.circleTop + call.circle);
			expect(art.width).toBeLessThan(call.circle * 0.7);
			const centre = (art.top + art.bottom) / 2;
			expect(Math.abs(centre - (call.circleTop + call.circle / 2))).toBeLessThan(4);
		}
	});

	test("the name pill sits on the circle's lower edge and the room clears it", () => {
		const call = phoneCallLayout(true, 393);
		const bottom = call.circleTop + call.circle;
		expect(call.pillTop).toBeLessThan(bottom);
		expect(call.pillTop).toBeGreaterThan(bottom - 20);
		expect(call.room).toBeGreaterThan(call.pillTop + 24);
	});

	test("the wide portrait keeps room for the captions", () => {
		const wide = wideCallLayout();
		expect(wide["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(wide["--call-hero-height"]).toBe("calc(var(--call-portrait-top) + var(--call-portrait-height) + 2.75rem)");
	});
});
