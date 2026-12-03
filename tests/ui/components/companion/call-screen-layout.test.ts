import { describe, expect, test } from "bun:test";
import { PHONE_ART_INSET_PX, phoneCallLayout, wideCallLayout } from "../../../../src/ui/components/companion/call-screen-layout";
import { PHONE_KEY_TOP_PX, PHONE_TOUCH_PX } from "../../../../src/ui/components/companion/phone-row";

describe("expanded call portrait", () => {
	test("the listening circle grows in place to two and a half times the idle head", () => {
		const viewport = { width: 393, height: 852 };
		const idle = phoneCallLayout("idle", viewport);
		const circle = phoneCallLayout("circle", viewport);
		expect(idle).toMatchObject({ x: 1, y: 1, dy: 0 });
		expect(circle.x).toBe(2.5);
		expect(circle.pillTop).toBeGreaterThan(idle.pillTop);
	});

	test("fits the painted character and name pill into the phone hero", () => {
		const artSide = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
		for (const viewport of [{ width: 393, height: 852 }, { width: 375, height: 667 }]) {
			const circle = phoneCallLayout("circle", viewport);
			const bust = phoneCallLayout("bust", viewport);
			const artTop = PHONE_KEY_TOP_PX + bust.dy - PHONE_ART_INSET_PX * bust.y;
			const paintedWidth = (415 - 96) / 512 * artSide * bust.x;
			const flameTop = artTop + 45 / 512 * artSide * bust.y;
			const bodyBottom = artTop + 474 / 512 * artSide * bust.y;
			expect(paintedWidth * 1.02 / viewport.width).toBeGreaterThanOrEqual(0.80);
			expect(paintedWidth * 1.07 / viewport.width).toBeLessThanOrEqual(0.85);
			expect(flameTop).toBeGreaterThan(0);
			expect(bodyBottom).toBeLessThan(bust.heroHeight);
			expect(bust.pillTop).toBeLessThan(bodyBottom);
			expect(bust.heroHeight).toBeGreaterThanOrEqual(Math.round(viewport.height * 0.45));
			expect(bust.heroHeight).toBeLessThanOrEqual(Math.round(viewport.height * 0.48));
			expect(bust.y / bust.x).toBeCloseTo(circle.y / circle.x);
		}
	});

	test("fits short landscape screens without flattening the character", () => {
		const bust = phoneCallLayout("bust", { width: 852, height: 393 });
		expect(bust.y / bust.x).toBeCloseTo(0.70);
		expect(bust.x * PHONE_TOUCH_PX).toBeLessThan(393);
	});

	test("the wide portrait keeps room for the captions", () => {
		const wide = wideCallLayout();
		expect(wide["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(wide["--call-hero-height"]).toBe("calc(var(--call-portrait-top) + var(--call-portrait-height) + 2.75rem)");
	});
});
