import { describe, expect, test } from "bun:test";
import { phoneCallLayout, wideCallLayout } from "../../../../src/ui/components/companion/call-screen-layout";

describe("expanded call portrait", () => {
	test("fits the phone portrait and name pill inside the top half", () => {
		const phone = phoneCallLayout(260);
		expect(phone["--call-hero-height"]).toBe("calc((100dvh - max(env(safe-area-inset-bottom), 260px)) / 2)");
		expect(phone["--call-portrait-width"]).toBe("min(58vw, max(0px, calc((var(--call-hero-height) - var(--call-portrait-top) - 2.75rem) / 1.5)))");
		expect(phone["--call-portrait-top"]).toContain("env(safe-area-inset-top)");
		expect(phone["--call-portrait-height"]).toBe("calc(var(--call-portrait-width) * 1.5)");
	});

	test("the wide portrait keeps room for the captions", () => {
		const wide = wideCallLayout();
		expect(wide["--call-portrait-width"]).toStartWith("min(40dvh, 360px,");
		expect(wide["--call-portrait-width"]).toContain(" - 8rem) / 1.5");
		expect(wide["--call-hero-height"]).toBe("calc(var(--call-portrait-top) + var(--call-portrait-height) + 2.75rem)");
	});
});
