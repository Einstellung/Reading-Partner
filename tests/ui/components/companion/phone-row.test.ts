import { describe, expect, test } from "bun:test";

import {
	PHONE_KEY_TOP_PX,
	PHONE_ROW_PX,
	PHONE_TOUCH_PX,
	phoneHeadShown,
	phoneLumen,
	phoneRowUse,
	readerTopInset,
} from "../../../../src/ui/components/companion/phone-row";

describe("phoneRowUse", () => {
	test("home keeps Settings in its row while Lumen is hidden", () => {
		expect(phoneRowUse("home", false)).toBe("inset");
	});
	test("other screens keep their usual layout while Lumen is hidden", () => {
		expect(phoneRowUse("topic", false)).toBe("none");
		expect(phoneRowUse("meals", false)).toBe("none");
	});
	test("the book and the PDF lesson handle Lumen themselves", () => {
		expect(phoneRowUse("reader", true)).toBe("none");
		expect(phoneRowUse("lesson", true)).toBe("none");
	});
	test("the shelf draws the row in its header", () => {
		expect(phoneRowUse("library", true)).toBe("own");
		expect(phoneRowUse("topic", true)).toBe("own");
	});
	test("home, meals and the rest start under the shell's row", () => {
		for (const kind of ["home", "meals", "meals-day", "meals-recipe", "settings"]) {
			expect(phoneRowUse(kind, true)).toBe("inset");
		}
	});
});

describe("over a book", () => {
	const base = { inReader: true, readerWants: false, live: false };
	test("Lumen goes away with the bars", () => {
		expect(phoneHeadShown(base)).toBe(false);
	});
	test("the bars or the lesson bring him and the call key up", () => {
		expect(phoneHeadShown({ ...base, readerWants: true })).toBe(true);
	});
	test("a call keeps the row visible with the bars away", () => {
		expect(phoneHeadShown({ ...base, live: true })).toBe(true);
	});
	test("off the book both are always up", () => {
		const off = { ...base, inReader: false };
		expect(phoneHeadShown(off)).toBe(true);
	});
});

test("a call moves the page under Lumen's circle, and only a call", () => {
	expect(readerTopInset({ atTop: true, live: true, room: 217, card: false })).toBe(217);
	expect(readerTopInset({ atTop: true, live: true, room: 395, card: true })).toBe(395);
	expect(readerTopInset({ atTop: true, live: false, room: PHONE_ROW_PX, card: false })).toBe(0);
	expect(readerTopInset({ atTop: false, live: true, room: 217, card: false })).toBe(0);
});

test("the call key is centred in the avatar row", () => {
	expect(PHONE_KEY_TOP_PX * 2 + PHONE_TOUCH_PX).toBe(PHONE_ROW_PX);
});

test("the shared value tells its listeners only of a change", () => {
	let calls = 0;
	const stop = phoneLumen.subscribe(() => {
		calls += 1;
	});
	phoneLumen.set({ atTop: true, live: false, room: PHONE_ROW_PX, card: false });
	phoneLumen.set({ atTop: true, live: false, room: PHONE_ROW_PX, card: false });
	phoneLumen.set({ atTop: true, live: true, room: 217, card: false });
	phoneLumen.set({ atTop: true, live: true, room: 217, card: true });
	stop();
	phoneLumen.set({ atTop: false, live: false, room: PHONE_ROW_PX, card: false });
	expect(calls).toBe(3);
	expect(phoneLumen.get()).toEqual({ atTop: false, live: false, room: PHONE_ROW_PX, card: false });
});
