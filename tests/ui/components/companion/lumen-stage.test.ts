import { describe, expect, test } from "bun:test";
import {
	escapeStep,
	BAR_HEAD_TOP_PX,
	BAR_HEIGHT_PX,
	COMPACT_HEAD_PX,
	callCircleTap,
	canExpandWideCall,
	keepsFreeRoom,
	modalityAfter,
	wideForm,
	wideStage,
	wideTap,
	wideUsesCallCircle,
} from "../../../../src/ui/components/companion/lumen-stage";
import { openLessonDoor, registerLessonDoor } from "../../../../src/reading/session/lesson-entry";
import { revealSplit, transcriptLines } from "../../../../src/ui/components/chat/transcript-reveal";

describe("taps on the idle head or call circle", () => {
	test("in a call a tap opens the call's conversation, or delivers to the one open", () => {
		for (const inReader of [false, true]) {
			expect(callCircleTap(true, inReader, false)).toBe("open-call");
			expect(callCircleTap(true, inReader, true)).toBe("chat-tap");
		}
	});

	test("outside a call the tap opens the lesson or the door", () => {
		expect(callCircleTap(false, true, false)).toBe("reader-tap");
		expect(callCircleTap(false, false, false)).toBe("open-door");
	});

	test("outside a call the lesson and door sheets handle the tap when open", () => {
		expect(callCircleTap(false, true, true)).toBe("chat-tap");
		expect(callCircleTap(false, false, true)).toBe("chat-tap");
	});
});

describe("wide stages", () => {
	test("the stage is read off what the shell has up", () => {
		expect(wideStage(false, false)).toBe("small");
		expect(wideStage(false, true)).toBe("page");
		expect(wideStage(true, true)).toBe("full");
	});

	test("small opens the appropriate conversation and a full call stays full", () => {
		expect(wideTap(true, "small")).toBe("reader-tap");
		expect(wideTap(false, "small")).toBe("open-door");
		expect(wideTap(false, "full")).toBe("none");
	});

	test("a wide chat page handles the tap over a book and off the book", () => {
		expect(wideTap(true, "page")).toBe("chat-tap");
		expect(wideTap(false, "page")).toBe("chat-tap");
	});

	test("Escape steps back one size and leaves the reader's page to the shell", () => {
		expect(escapeStep(true, true)).toBe("exit-full");
		expect(escapeStep(false, true)).toBe("close-door");
		expect(escapeStep(false, false)).toBeNull();
	});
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

describe("wide forms", () => {
	test("the sheet and the door use the circle, with the reader bar and the full screen keeping their own forms", () => {
		expect(wideUsesCallCircle(false, "small")).toBe(true);
		expect(wideUsesCallCircle(false, "page")).toBe(true);
		expect(wideUsesCallCircle(true, "small")).toBe(false);
		expect(wideUsesCallCircle(true, "page")).toBe(false);
		expect(wideUsesCallCircle(false, "full")).toBe(false);
	});

	test("only the reader and its conversation have a compact bar", () => {
		expect(wideForm("small", false)).toBe("free");
		expect(wideForm("small", true)).toBe("bar");
		expect(wideForm("page", false)).toBe("free");
		expect(wideForm("page", true)).toBe("bar");
		expect(wideForm("full", true)).toBe("full");
	});

	test("a live call can expand from the book or any conversation page", () => {
		expect(canExpandWideCall(false, "small", "bar")).toBe(false);
		expect(canExpandWideCall(false, "page", "bar")).toBe(false);
		expect(canExpandWideCall(true, "small", "bar")).toBe(true);
		expect(canExpandWideCall(true, "page", "bar")).toBe(true);
		expect(canExpandWideCall(true, "small", "free")).toBe(false);
		expect(canExpandWideCall(true, "page", "free")).toBe(true);
		expect(canExpandWideCall(true, "full", "full")).toBe(false);
	});

	test("the compact avatar is centred inside the reader bar", () => {
		expect(BAR_HEAD_TOP_PX * 2 + COMPACT_HEAD_PX).toBe(BAR_HEIGHT_PX);
	});

	test("only a wide screen off the book with Lumen drawn keeps the room", () => {
		expect(keepsFreeRoom(false, true, false)).toBe(true);
		expect(keepsFreeRoom(false, true, true)).toBe(false);
		expect(keepsFreeRoom(false, false, false)).toBe(false);
		expect(keepsFreeRoom(true, true, false)).toBe(false);
	});

	test("a press is the pointer, Tab the keyboard, Escape and Enter change nothing", () => {
		expect(modalityAfter("keyboard", { type: "pointerdown" })).toBe("pointer");
		expect(modalityAfter("pointer", { type: "keydown", key: "Tab" })).toBe("keyboard");
		expect(modalityAfter("pointer", { type: "keydown", key: "Escape" })).toBe("pointer");
		expect(modalityAfter("keyboard", { type: "keydown", key: "Enter" })).toBe("keyboard");
	});
});

test("the lesson door runs the last door registered and falls back without one", () => {
	expect(openLessonDoor()).toBe(false);
	let hits = 0;
	const off = registerLessonDoor(() => { hits++; });
	const stale = registerLessonDoor(() => { hits += 10; });
	off();
	expect(openLessonDoor()).toBe(true);
	expect(hits).toBe(10);
	stale();
	expect(openLessonDoor()).toBe(false);
});
