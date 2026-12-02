import { expect, test } from "bun:test";
import { INTERRUPTED_MARK } from "../../../../src/soul/voice/voice-session";
import { transcriptLines } from "../../../../src/ui/components/companion/transcript-reveal";

test("captions leave the interruption note out of the spoken reply", () => {
	const lines = transcriptLines([
		{ role: "ai", text: `我在。\n${INTERRUPTED_MARK}\n`, ts: 1 },
		{ role: "user", text: `我在。\n${INTERRUPTED_MARK}`, ts: 2 },
		{ role: "ai", text: `我在。\n${INTERRUPTED_MARK}\n你好`, ts: 3 },
		{ role: "ai", text: "我在。 (in English)", ts: 4 },
	]);
	expect(lines.map((line) => line.text)).toEqual([
		"我在。",
		`我在。\n${INTERRUPTED_MARK}`,
		`我在。\n${INTERRUPTED_MARK}\n你好`,
		"我在。 (in English)",
	]);
});
