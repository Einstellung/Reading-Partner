import { describe, expect, test } from "bun:test";

import {
	PHONE_CALL_PILL_BOTTOM_PX,
	PHONE_CALL_PILL_TOP_PX,
	PHONE_KEY_TOP_PX,
	PHONE_ROW_PX,
	PHONE_TOUCH_PX,
	phoneHeadShown,
	phoneKeyShown,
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
	const base = { inReader: true, readerWants: false, live: false, stage: "small" as const };
	test("Lumen goes away with the bars", () => {
		expect(phoneHeadShown(base)).toBe(false);
		expect(phoneKeyShown(base)).toBe(false);
	});
	test("the bars or the lesson bring him and the call key up", () => {
		expect(phoneHeadShown({ ...base, readerWants: true })).toBe(true);
		expect(phoneKeyShown({ ...base, readerWants: true })).toBe(true);
	});
	test("a small call keeps him and leaves the pill to the bars", () => {
		expect(phoneHeadShown({ ...base, live: true })).toBe(true);
		expect(phoneKeyShown({ ...base, live: true })).toBe(false);
		expect(phoneKeyShown({ ...base, live: true, readerWants: true })).toBe(true);
	});
	test("grown, the pill is back", () => {
		expect(phoneKeyShown({ ...base, live: true, stage: "mid" })).toBe(true);
	});
	test("off the book both are always up", () => {
		const off = { ...base, inReader: false };
		expect(phoneHeadShown(off)).toBe(true);
		expect(phoneKeyShown(off)).toBe(true);
	});
});

test("a call moves the page under the row, and only a call", () => {
	expect(readerTopInset(true, true)).toBe(PHONE_ROW_PX);
	expect(readerTopInset(false, true)).toBe(0);
	expect(readerTopInset(true, false)).toBe(0);
});

test("head, one-line pill and call key fit the row", () => {
	const pill = 20;
	expect(PHONE_TOUCH_PX + 2 + pill).toBeLessThanOrEqual(PHONE_ROW_PX);
	expect(PHONE_KEY_TOP_PX * 2 + PHONE_TOUCH_PX).toBe(PHONE_ROW_PX);
});

test("the vertical pill keeps the hang-up key in the call key's spot", () => {
	expect(PHONE_CALL_PILL_TOP_PX + 5).toBe(PHONE_KEY_TOP_PX);
	expect(PHONE_CALL_PILL_BOTTOM_PX).toBe(PHONE_KEY_TOP_PX + 44 + 4 + 44 + 5);
});

test("the shared value tells its listeners only of a change", () => {
	let calls = 0;
	const stop = phoneLumen.subscribe(() => {
		calls += 1;
	});
	phoneLumen.set({ atTop: true, live: false });
	phoneLumen.set({ atTop: true, live: false });
	phoneLumen.set({ atTop: true, live: true });
	stop();
	phoneLumen.set({ atTop: false, live: false });
	expect(calls).toBe(2);
	expect(phoneLumen.get()).toEqual({ atTop: false, live: false });
});
