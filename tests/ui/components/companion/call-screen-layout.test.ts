import { describe, expect, test } from "bun:test";
import {
	PHONE_ART_INSET_PX,
	PHONE_CALL_PILL_PX,
	phoneCallLayout,
	phoneCallStage,
	swipeCollapses,
	wideCallLayout,
} from "../../../../src/ui/components/companion/call-screen-layout";
import { PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "../../../../src/ui/components/companion/phone-row";

describe("call layouts", () => {
	const artSide = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
	const paint = (layout: ReturnType<typeof phoneCallLayout>) => {
		const artTop = PHONE_KEY_TOP_PX + layout.dy - PHONE_ART_INSET_PX * layout.scale;
		return {
			top: artTop + 45 / 512 * artSide * layout.scale,
			tuft: artTop + 20 / 512 * artSide * layout.scale,
			mouth: artTop + 0.663 * artSide * layout.scale,
			bottom: artTop + 474 / 512 * artSide * layout.scale,
			width: (415 - 96) / 512 * artSide * layout.scale,
		};
	};
	const phones = [{ width: 375, height: 667 }, { width: 393, height: 852 }, { width: 430, height: 932 }];

	test("every call starts in the circle, and the third key toggles the card", () => {
		expect(phoneCallStage(false, true)).toBe("idle");
		expect(phoneCallStage(true, false)).toBe("circle");
		expect(phoneCallStage(true, true)).toBe("card");
	});

	test("outside a call the head stays the idle avatar", () => {
		const idle = phoneCallLayout("idle", phones[1]!);
		expect(idle).toMatchObject({ scale: 1, dy: 0, room: PHONE_ROW_PX });
	});

	test("in a call the circle is about 40% of the width, level with the corner keys", () => {
		for (const viewport of phones) {
			const call = phoneCallLayout("circle", viewport);
			expect(call.circle / viewport.width).toBeGreaterThan(0.38);
			expect(call.circle / viewport.width).toBeLessThan(0.42);
			expect(call.circleTop).toBe(PHONE_KEY_TOP_PX);
		}
	});

	test("the whole character sits centred inside the halo", () => {
		for (const viewport of phones) {
			const call = phoneCallLayout("circle", viewport);
			const art = paint(call);
			expect(art.top).toBeGreaterThan(call.circleTop);
			expect(art.bottom).toBeLessThan(call.circleTop + call.circle);
			expect(art.width).toBeLessThan(call.circle * 0.7);
			const centre = (art.top + art.bottom) / 2;
			expect(Math.abs(centre - (call.circleTop + call.circle / 2))).toBeLessThan(4);
		}
	});

	test("the name pill sits on the circle's lower edge and the room clears it", () => {
		const call = phoneCallLayout("circle", phones[1]!);
		const bottom = call.circleTop + call.circle;
		expect(call.pillTop).toBeLessThan(bottom);
		expect(call.pillTop).toBeGreaterThan(bottom - 20);
		expect(call.room).toBe(call.pillTop + PHONE_CALL_PILL_PX + 8);
	});

	test("the card fills a little under half the screen, Lumen large and cut by its edge", () => {
		for (const viewport of phones) {
			const card = phoneCallLayout("card", viewport);
			expect(card.cardBottom / viewport.height).toBeGreaterThan(0.43);
			expect(card.cardBottom / viewport.height).toBeLessThan(0.48);
			const art = paint(card);
			// The tuft's tip clears the pill, the face is in the card and the body runs past it.
			expect(art.tuft).toBeGreaterThan(card.pillTop + PHONE_CALL_PILL_PX);
			expect(art.mouth).toBeLessThan(card.cardBottom - 20);
			expect(art.bottom).toBeGreaterThan(card.cardBottom);
			expect(art.width / viewport.width).toBeGreaterThan(0.45);
			expect(card.room).toBeGreaterThan(card.cardBottom);
		}
	});

	test("the card's pill sits on the corner keys' midline", () => {
		const card = phoneCallLayout("card", phones[1]!);
		expect(card.pillTop + PHONE_CALL_PILL_PX / 2).toBe(PHONE_KEY_TOP_PX + PHONE_TOUCH_PX / 2);
	});

	test("only an upward swipe collapses the card", () => {
		expect(swipeCollapses(4, -60)).toBe(true);
		expect(swipeCollapses(0, -12)).toBe(false);
		expect(swipeCollapses(0, 60)).toBe(false);
		expect(swipeCollapses(80, -50)).toBe(false);
	});

	test("the wide portrait keeps room for the captions", () => {
		const wide = wideCallLayout();
		expect(wide["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(wide["--call-hero-height"]).toBe("calc(var(--call-portrait-top) + var(--call-portrait-height) + 2.75rem)");
	});
});
