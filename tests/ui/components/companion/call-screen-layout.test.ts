import { describe, expect, test } from "bun:test";
import { expandedHeadLayout } from "../../../../src/ui/components/companion/call-screen-layout";

describe("expanded call portrait", () => {
	test("uses the width for each shell and stage", () => {
		expect(expandedHeadLayout("half", true)["--call-portrait-width"]).toStartWith("min(58vw,");
		expect(expandedHeadLayout("full", true)["--call-portrait-width"]).toStartWith("min(65vw,");
		expect(expandedHeadLayout("full", false)["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
	});

	test("reserves portrait and content room within the visible height", () => {
		const half = expandedHeadLayout("half", true, 260);
		const phone = expandedHeadLayout("full", true, 260);
		const wide = expandedHeadLayout("full", false);
		expect(half["--call-portrait-top"]).toContain("env(safe-area-inset-top)");
		expect(half["--call-portrait-width"]).toContain("max(env(safe-area-inset-bottom), 260px)");
		expect(half["--call-portrait-width"]).toContain(" - 13rem) / 1.5");
		expect(phone["--call-portrait-width"]).toContain(" - 12.25rem) / 1.5");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(half["--call-portrait-height"]).toBe("calc(var(--call-portrait-width) * 1.5)");
		expect(half["--call-hero-height"]).toContain("max(env(safe-area-inset-bottom), 260px)");
		expect(half["--call-hero-height"]).toContain(phone["--call-hero-height"]);
		expect(wide["--call-hero-height"]).toBe(phone["--call-hero-height"]);
	});
});
