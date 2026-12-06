import { describe, expect, test } from "bun:test";
import {
	COMPACT_ART_INSET_PX,
	PHONE_ART_INSET_PX,
	PHONE_CALL_PILL_PX,
	PHONE_CARD_HANDLE_INSET_PX,
	WIDE_KEY_TOP_PX,
	barCallLayout,
	callCircleStage,
	phoneCallLayout,
	swipeCollapses,
	wideCallLayout,
	wideCircleLayout,
} from "../../../../src/ui/components/companion/call-screen-layout";
import { BAR_HEAD_TOP_PX, BAR_HEIGHT_PX, COMPACT_HEAD_PX, FREE_ROOM_PX } from "../../../../src/ui/components/companion/lumen-stage";
import { PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "../../../../src/ui/components/companion/phone-row";

describe("call layouts", () => {
	const artSide = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
	const paint = (layout: ReturnType<typeof wideCircleLayout>) => {
		const artTop = layout.circleTop + layout.dy - PHONE_ART_INSET_PX * layout.scale;
		return {
			top: artTop + 45 / 512 * artSide * layout.scale,
			mouth: artTop + 0.663 * artSide * layout.scale,
			bottom: artTop + 474 / 512 * artSide * layout.scale,
			height: (474 - 45) / 512 * artSide * layout.scale,
			width: (415 - 96) / 512 * artSide * layout.scale,
		};
	};
	// The live poses reach past the resting paint: the tuft stretched, the body bounced (from art.top, in art heights).
	const PAINT_POSE_TOP = (0.055 * 512 - 45) / (474 - 45);
	const PAINT_POSE_BOTTOM = (0.947 * 512 - 45) / (474 - 45);
	const phones = [{ width: 375, height: 667 }, { width: 393, height: 852 }, { width: 430, height: 932 }];

	test("every call starts in the circle, and the third key toggles the card", () => {
		expect(callCircleStage(false, true)).toBe("idle");
		expect(callCircleStage(true, false)).toBe("circle");
		expect(callCircleStage(true, true)).toBe("card");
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

	test("the wide shell uses a fixed circle, level with the corner key, with room to scroll past the pill", () => {
		const idle = wideCircleLayout(false);
		const active = wideCircleLayout(true);
		expect(idle).toMatchObject({ circleTop: WIDE_KEY_TOP_PX, scale: 1, dy: 0, room: FREE_ROOM_PX });
		expect(active).toMatchObject({ circle: 180, circleTop: WIDE_KEY_TOP_PX });
		const bottom = active.circleTop + active.circle;
		const art = paint(active);
		expect(art.top).toBeGreaterThan(active.circleTop);
		expect(art.bottom).toBeLessThan(bottom);
		expect(Math.abs((art.top + art.bottom) / 2 - (active.circleTop + active.circle / 2))).toBeLessThan(4);
		expect(active.pillTop).toBeLessThan(bottom);
		expect(active.room).toBeGreaterThan(active.pillTop + PHONE_CALL_PILL_PX);
	});

	test("the card fills a little under half the screen, Lumen whole, large and centred in it", () => {
		for (const viewport of phones) {
			const card = phoneCallLayout("card", viewport);
			expect(card.cardBottom / viewport.height).toBeGreaterThan(0.43);
			expect(card.cardBottom / viewport.height).toBeLessThan(0.48);
			const art = paint(card);
			const handleTop = card.cardBottom - PHONE_CARD_HANDLE_INSET_PX;
			// The tuft's tip clears the pill and the body clears the handle, at rest and in the live poses.
			expect(art.top - card.pillTop - PHONE_CALL_PILL_PX).toBeGreaterThan(12);
			expect(handleTop - art.bottom).toBeGreaterThan(12);
			expect(art.top - card.pillTop - PHONE_CALL_PILL_PX - (handleTop - art.bottom)).toBeLessThan(8);
			expect(art.top + art.height * PAINT_POSE_TOP).toBeGreaterThan(card.pillTop + PHONE_CALL_PILL_PX);
			expect(art.top + art.height * PAINT_POSE_BOTTOM).toBeLessThan(handleTop);
			expect(art.height / (handleTop - card.pillTop - PHONE_CALL_PILL_PX)).toBeGreaterThan(0.82);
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

describe("the reader bar's call", () => {
	// The live poses' reach, as fractions of the art's box (call-screen-layout.ts PAINT_*).
	const reach = (layout: ReturnType<typeof barCallLayout>) => {
		const art = (COMPACT_HEAD_PX + 2 * COMPACT_ART_INSET_PX) * layout.scale;
		const centre = COMPACT_HEAD_PX / 2;
		return { top: centre - art / 2 + 0.055 * art, bottom: centre - art / 2 + 0.947 * art };
	};

	test("outside a call the head is the bar's own size and the halo shrinks into it, hidden", () => {
		const idle = barCallLayout(false);
		expect(idle.scale).toBe(1);
		expect(idle.halo * idle.haloScale).toBe(COMPACT_HEAD_PX);
	});

	test("a call grows him a quarter about his centre, in a halo the size the call circle gives him", () => {
		const call = barCallLayout(true);
		expect(call.scale).toBe(1.25);
		expect(call.haloScale).toBe(1);
		expect(call.halo).toBe(barCallLayout(false).halo);
		// Centred on the head, and so on the bar.
		expect(call.haloTop + call.halo / 2).toBe(COMPACT_HEAD_PX / 2);
		expect(BAR_HEAD_TOP_PX + COMPACT_HEAD_PX / 2).toBe(BAR_HEIGHT_PX / 2);
		const art = reach(call);
		expect(art.top).toBeGreaterThan(call.haloTop);
		expect(art.bottom).toBeLessThan(call.haloTop + call.halo);
		// Filling it as he fills the call circle.
		expect((art.bottom - art.top) / call.halo).toBeCloseTo(0.85, 2);
	});

	test("the halo and its ring stay inside the bar, off the book's first line", () => {
		const call = barCallLayout(true);
		expect(BAR_HEAD_TOP_PX + call.haloTop).toBeGreaterThanOrEqual(0);
		expect(call.haloBottom).toBeLessThanOrEqual(BAR_HEIGHT_PX);
		expect(BAR_HEAD_TOP_PX + reach(call).bottom).toBeLessThan(BAR_HEIGHT_PX);
	});
});
