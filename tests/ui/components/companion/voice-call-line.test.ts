// Whether a tap on the call key may build a call (use-voice-call.ts lineTaken).
// A call that failed to start, or that iOS ended, used to keep the line: the
// phone holds one Lumen for the app's life, so every later tap returned before
// touching the plugin and the key did nothing until a relaunch.
//
// Run: bun test tests/ui/components/companion/voice-call-line.test.ts

import { expect, test } from "bun:test";

import { lineTaken } from "../../../../src/ui/components/companion/use-voice-call";
import type { VoiceCallSnapshot } from "../../../../src/soul/voice/voice-call";

function held(running: boolean): { snapshot(): VoiceCallSnapshot } {
	return { snapshot: () => ({ running }) as VoiceCallSnapshot };
}

test("no call and no start on its way: the line is free", () => {
	expect(lineTaken(null, false)).toBe(false);
});

test("a start on its way takes the line, so a double tap builds one call", () => {
	expect(lineTaken(null, true)).toBe(true);
	expect(lineTaken(held(false), true)).toBe(true);
});

test("a call that is up takes the line", () => {
	expect(lineTaken(held(true), false)).toBe(true);
});

test("a call that failed to start or was ended by the device leaves the line free", () => {
	expect(lineTaken(held(false), false)).toBe(false);
});
