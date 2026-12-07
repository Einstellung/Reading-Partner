import { expect, test } from "bun:test";
import { ENVELOPE_WINDOW_MS, speechEnvelopeFor } from "../../src/demo/voice";

const fixed = () => 0.5;

test("a line's envelope lasts as long as the line is spoken, one value per window", () => {
	const text = "你听到这个消息一定很高兴";
	const values = speechEnvelopeFor(text, 8, fixed);
	const ms = (Array.from(text).length / 8) * 1000;
	expect(values.length).toBe(Math.ceil(ms / ENVELOPE_WINDOW_MS));
	for (const v of values) {
		expect(v).toBeGreaterThanOrEqual(0);
		expect(v).toBeLessThanOrEqual(1);
	}
	// Every syllable rises and falls: it peaks near its height and touches zero at its start.
	const per = ms / Array.from(text).length;
	const windows = per / ENVELOPE_WINDOW_MS;
	// The windows straddle each peak, so the top sampled value is just under it.
	expect(Math.max(...values)).toBeLessThanOrEqual(0.35 + 0.5 * 0.5);
	expect(Math.max(...values)).toBeGreaterThan(0.55);
	expect(values[0]).toBe(0);
	expect(values[Math.round(windows)]).toBeLessThan(0.1);
});

test("punctuation and spaces are quiet", () => {
	const values = speechEnvelopeFor("好，。 好", 4, fixed);
	const per = 1000 / 4 / ENVELOPE_WINDOW_MS;
	const quiet = values.slice(Math.ceil(per), Math.floor(4 * per));
	expect(quiet.length).toBeGreaterThan(0);
	expect(quiet.every((v) => v === 0)).toBe(true);
	expect(Math.max(...values.slice(0, per))).toBeGreaterThan(0.3);
});

test("a short line still gets a fraction of a second, and each syllable its own height", () => {
	expect(speechEnvelopeFor("好", 8, fixed).length).toBe(Math.ceil(600 / ENVELOPE_WINDOW_MS));
	let n = 0;
	const rising = () => [0, 1][n++ % 2];
	const values = speechEnvelopeFor("一二", 2, rising);
	const half = values.length / 2;
	expect(Math.max(...values.slice(0, half))).toBeCloseTo(0.35, 1);
	expect(Math.max(...values.slice(half))).toBeCloseTo(0.85, 1);
	expect(Math.max(...values.slice(half))).toBeGreaterThan(Math.max(...values.slice(0, half)) + 0.4);
});
