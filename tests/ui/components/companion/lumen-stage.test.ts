import { describe, expect, test } from "bun:test";
import {
	escapeStep,
	growPhone,
	phoneTap,
	pillLine,
	shrinkPhone,
	stageAfterDrag,
	wideStage,
	wideTap,
} from "../../../../src/ui/components/companion/lumen-stage";
import { lumenTapInReader, onLumenTapInReader } from "../../../../src/ui/components/companion/lumen-tap";
import { revealSplit, transcriptLines } from "../../../../src/ui/components/companion/transcript-reveal";

describe("phone stages", () => {
	test("a tap grows one size and stops at the whole screen", () => {
		expect(growPhone("small")).toBe("mid");
		expect(growPhone("mid")).toBe("half");
		expect(growPhone("half")).toBe("full");
		expect(growPhone("full")).toBe("full");
		expect(shrinkPhone("full")).toBe("half");
		expect(shrinkPhone("small")).toBe("small");
	});

	test("a drag moves one size per step, down grows, a short one is a tap", () => {
		expect(stageAfterDrag("small", 5)).toBe("small");
		expect(stageAfterDrag("small", 30)).toBe("mid");
		expect(stageAfterDrag("small", 170)).toBe("half");
		expect(stageAfterDrag("half", -90)).toBe("mid");
		expect(stageAfterDrag("mid", 900)).toBe("full");
		expect(stageAfterDrag("mid", -900)).toBe("small");
	});

	test("outside a call the tap is a way in, in a call it grows", () => {
		expect(phoneTap(false, true, "small")).toBe("reader-tap");
		expect(phoneTap(false, false, "small")).toBe("open-door");
		expect(phoneTap(true, true, "mid")).toBe("grow");
		expect(phoneTap(true, false, "full")).toBe("none");
	});
});

describe("wide stages", () => {
	test("the stage is read off what the shell has up", () => {
		expect(wideStage(false, false)).toBe("small");
		expect(wideStage(false, true)).toBe("page");
		expect(wideStage(true, true)).toBe("full");
	});

	test("small opens the page, the page opens the whole screen only in a call", () => {
		expect(wideTap(true, true, "small")).toBe("reader-tap");
		expect(wideTap(false, false, "small")).toBe("open-door");
		expect(wideTap(true, true, "page")).toBe("enter-full");
		expect(wideTap(false, true, "page")).toBe("none");
		expect(wideTap(true, false, "full")).toBe("none");
	});

	test("Escape steps back one size and leaves the reader's page to the shell", () => {
		expect(escapeStep(true, true)).toBe("exit-full");
		expect(escapeStep(false, true)).toBe("close-door");
		expect(escapeStep(false, false)).toBeNull();
	});
});

test("the pill files for a moment, then says the call is up", () => {
	expect(pillLine(false, true, "Frankenstein")).toEqual({ kind: "none" });
	expect(pillLine(true, true, "Frankenstein")).toEqual({ kind: "filed", place: "Frankenstein" });
	expect(pillLine(true, false, "Frankenstein")).toEqual({ kind: "in-call" });
});

describe("transcript reveal", () => {
	test("characters come in at the rate, the newest grey", () => {
		expect(revealSplit("我在。你好", 0, 10)).toEqual({ done: "", tail: "我", complete: false });
		expect(revealSplit("我在。你好", 250, 10)).toEqual({ done: "我在", tail: "。", complete: false });
		expect(revealSplit("我在。你好", 5000, 10)).toEqual({ done: "我在。你好", tail: "", complete: true });
	});

	test("a surrogate pair is one character", () => {
		expect(revealSplit("a😀b", 100, 10)).toEqual({ done: "a", tail: "😀", complete: false });
	});

	test("lines keep who said them and drop empty rows", () => {
		const lines = transcriptLines(
			[
				{ role: "ai", text: "我在。", ts: 1, id: "a" },
				{ role: "user", text: "  ", ts: 2 },
				{ role: "user", text: "读到了", ts: 3 },
			],
			8,
		);
		expect(lines).toEqual([
			{ key: "a", who: "lumen", text: "我在。" },
			{ key: "3:2", who: "reader", text: "读到了" },
		]);
	});
});

test("the reader's tap runs the last handler registered and falls back without one", () => {
	expect(lumenTapInReader()).toBe(false);
	let hits = 0;
	const off = onLumenTapInReader(() => hits++);
	const stale = onLumenTapInReader(() => (hits += 10));
	off();
	expect(lumenTapInReader()).toBe(true);
	expect(hits).toBe(10);
	stale();
	expect(lumenTapInReader()).toBe(false);
});
