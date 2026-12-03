import { describe, expect, test } from "bun:test";
import { phoneCallLayout, wideCallLayout } from "../../../../src/ui/components/companion/call-screen-layout";

describe("expanded call portrait", () => {
	test("the listening circle grows in place to two and a half times the idle head", () => {
		const viewport = { width: 393, height: 852 };
		const idle = phoneCallLayout("idle", viewport);
		const circle = phoneCallLayout("circle", viewport);
		expect(idle).toMatchObject({ x: 1, y: 1, dy: 0 });
		expect(circle).toMatchObject({ x: 2.5, y: 2.5, dy: 0 });
		expect(circle.pillTop).toBeGreaterThan(idle.pillTop);
	});

	test("fits the bust and name pill into the top 45% of each phone viewport", () => {
		for (const viewport of [{ width: 393, height: 852 }, { width: 375, height: 667 }]) {
			const bust = phoneCallLayout("bust", viewport);
			expect(bust.heroHeight).toBe(Math.round(viewport.height * 0.45));
			expect(bust.pillTop).toBeLessThan(bust.heroHeight);
			expect(bust.x).toBeGreaterThan(2.5);
			expect(bust.y).toBeGreaterThan(2.5);
			expect(bust.dy).toBeLessThan(0);
		}
	});

	test("the wide portrait keeps room for the captions", () => {
		const wide = wideCallLayout();
		expect(wide["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(wide["--call-hero-height"]).toBe("calc(var(--call-portrait-top) + var(--call-portrait-height) + 2.75rem)");
	});
});
