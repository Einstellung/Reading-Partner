// What the companion's render layer owes the maths (src/ui/components/companion/Companion.tsx):
// one rAF loop writing custom properties onto one element, a loop that stops
// when nobody can see it, a subscription that comes down with the component,
// and — the reason any of it is shaped this way — not one re-render per level
// event, per breath or per blink.
//
// The frame loop is driven by hand. A real rAF in a headless window fires on a
// timer, and a test that waited for it would be asserting the timer.
//
// Run: bun test.

import { afterEach, beforeEach, expect, test } from "bun:test";

import {
	type SpeechEnvelope,
	type VoiceCallHandle,
	type OrbPhase,
} from "../../../../src/ui/components/orb/orb";
import { ACT, ACT_EASE_MS } from "../../../../src/ui/components/companion/companion-motion";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();
afterEach(cleanup);

const { Companion } = await import("../../../../src/ui/components/companion/Companion");

// The frame queue, standing in for the browser's.
let pending: FrameRequestCallback[] = [];
let cancelled: number[] = [];
let realRaf: typeof globalThis.requestAnimationFrame;
let realCancel: typeof globalThis.cancelAnimationFrame;
let realMatchMedia: typeof window.matchMedia;

beforeEach(() => {
	pending = [];
	cancelled = [];
	realRaf = globalThis.requestAnimationFrame;
	realCancel = globalThis.cancelAnimationFrame;
	realMatchMedia = window.matchMedia;
	let id = 0;
	globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
		pending.push(cb);
		return ++id;
	}) as typeof globalThis.requestAnimationFrame;
	globalThis.cancelAnimationFrame = ((handle: number) => {
		cancelled.push(handle);
	}) as typeof globalThis.cancelAnimationFrame;
	reducedMotion(false);
});

afterEach(() => {
	globalThis.requestAnimationFrame = realRaf;
	globalThis.cancelAnimationFrame = realCancel;
	window.matchMedia = realMatchMedia;
});

function reducedMotion(on: boolean) {
	window.matchMedia = ((query: string) =>
		({
			matches: on && query.includes("prefers-reduced-motion"),
			media: query,
			addEventListener() {},
			removeEventListener() {},
		}) as unknown as MediaQueryList) as typeof window.matchMedia;
}

function frame(now: number) {
	const due = pending;
	pending = [];
	for (const cb of due) cb(now);
}

// A session under the test's control, counting how many times the component
// asked what phase it is in — which is once per render and the only reason to
// read it.
function session(phase: OrbPhase) {
	const emit: ((value: number) => void)[] = [];
	const envelopes: ((e: SpeechEnvelope | null) => void)[] = [];
	let unsubscribed = 0;
	let envelopeOff = 0;
	let reads = 0;
	const calls: string[] = [];
	const handle = {
		start: () => void calls.push("start"),
		stop: () => void calls.push("stop"),
		error: null,
		subscribeLevel: (cb: (value: number) => void) => {
			emit.push(cb);
			return () => {
				unsubscribed++;
			};
		},
		subscribeEnvelope: (cb: (e: SpeechEnvelope | null) => void) => {
			envelopes.push(cb);
			return () => {
				envelopeOff++;
			};
		},
	} as unknown as VoiceCallHandle;
	Object.defineProperty(handle, "phase", {
		get() {
			reads++;
			return phase;
		},
	});
	return {
		handle,
		calls,
		level: (value: number) => emit.forEach((cb) => cb(value)),
		envelope: (e: SpeechEnvelope | null) => envelopes.forEach((cb) => cb(e)),
		get renders() {
			return reads;
		},
		get unsubscribed() {
			return unsubscribed;
		},
		get envelopeOff() {
			return envelopeOff;
		},
	};
}

function body(container: HTMLElement): HTMLElement {
	const el = container.querySelector("[data-companion]");
	expect(el).toBeTruthy();
	return el as HTMLElement;
}

const num = (el: HTMLElement, name: string) => Number(el.style.getPropertyValue(name));

function shownPose(container: HTMLElement): string | null {
	return container.querySelector("[data-companion-pose][data-shown]")?.getAttribute("data-companion-pose") ?? null;
}
function poseImage(container: HTMLElement, pose: string): HTMLElement {
	return container.querySelector(`[data-companion-pose=${pose}]`) as HTMLElement;
}
function liveFigure(container: HTMLElement): HTMLElement {
	return container.querySelector("[data-companion-live]") as HTMLElement;
}

test("a frame writes the whole pose onto one element", () => {
	const s = session("listening");
	const { container } = render(<Companion handle={s.handle} />);
	frame(0);
	const el = body(container);
	for (const name of [
		"--companion-sx",
		"--companion-sy",
		"--companion-glow",
		"--companion-core",
		"--companion-pool",
		"--companion-tuft-y",
		"--companion-eye",
		"--companion-gx",
	]) {
		expect(Number.isFinite(num(el, name))).toBe(true);
	}
	expect(el.style.getPropertyValue("--companion-tilt")).toMatch(/deg$/);
	expect(el.style.getPropertyValue("--companion-x")).toMatch(/%$/);
	expect(num(el, "--companion-sx")).toBeCloseTo(ACT.listen.base, 1);
	expect(num(el, "--companion-glow")).toBeCloseTo(ACT.listen.glowBase, 2);
});

test("the acts reach the element: mouth, pose and where the eyes are", () => {
	// Past the crossfade in every case, so what is read back is the act itself
	// and not a frame on the way into it.
	const settle = (from: number) => {
		for (let i = 0; i <= 40; i++) frame(from + i * (ACT_EASE_MS / 20));
		return from + 40 * (ACT_EASE_MS / 20);
	};

	const listening = session("listening");
	const listen = render(<Companion handle={listening.handle} />);
	let now = settle(0);
	const a = body(listen.container);
	expect(shownPose(listen.container)).toBe(null);
	expect(num(a, "--companion-mouth-curve")).toBe(1);
	expect(num(a, "--companion-mouth-mix")).toBe(0);
	expect(num(a, "--companion-eye-scale")).toBeGreaterThan(1);

	const thinking = session("thinking");
	const think = render(<Companion handle={thinking.handle} />);
	now = settle(now);
	const b = body(think.container);
	expect(num(b, "--companion-mouth-curve")).toBeCloseTo(ACT.think.mouthCurve, 3);
	// Thinking is drawn as its pose, over a body looking at nothing: a little low, ahead.
	expect(shownPose(think.container)).toBe("think");
	expect(num(b, "--companion-gy")).toBeGreaterThan(0);
	expect(Math.abs(num(b, "--companion-gx"))).toBeLessThan(0.1);

	const checking = session("thinking");
	const check = render(<Companion handle={checking.handle} attention="work" />);
	now = settle(now);
	const c = body(check.container);
	// Working: the typing pose, and under it a body that does not move against it.
	expect(shownPose(check.container)).toBe("type");
	expect(Math.abs(num(c, "--companion-gx"))).toBeLessThan(0.1);
	expect(Math.abs(parseFloat(c.style.getPropertyValue("--companion-tilt")))).toBeLessThan(1);

	const talking = session("speaking");
	const speak = render(<Companion handle={talking.handle} />);
	now = settle(now + 4000);
	talking.level(0.9);
	for (let i = 0; i <= 30; i++) frame(now + i * (1000 / 60));
	const d = body(speak.container);
	expect(shownPose(speak.container)).toBe(null);
	expect(num(d, "--companion-mouth-mix")).toBeCloseTo(1, 3);
	// The round mouth is the act's; how far it opens is the voice's. This call
	// has handed no sentence over, and a loud room does not open it — see
	// "speaking draws the mouth from the voice and not from the microphone".
	expect(num(d, "--companion-mouth-open")).toBe(0);
});

test("listening holds one size however loud the room is", () => {
	const s = session("listening");
	const { container } = render(<Companion handle={s.handle} />);
	const el = body(container);
	for (let i = 0; i <= 40; i++) frame(i * 20);
	const still = num(el, "--companion-sx");
	s.level(1);
	for (let i = 41; i <= 160; i++) frame(i * 20);
	expect(num(el, "--companion-sx")).toBeCloseTo(still, 4);
	expect(num(el, "--companion-sy")).toBeCloseTo(num(el, "--companion-sx"), 4);
	// The tuft is where the room goes instead.
	expect(num(el, "--companion-tuft-y")).toBeGreaterThan(ACT.listen.tuftBase);
});

test("the level reaches the body through the frame loop", () => {
	const s = session("listening");
	const { container } = render(<Companion handle={s.handle} />);
	const el = body(container);
	frame(0);
	const quiet = num(el, "--companion-glow");
	s.level(1);
	for (let i = 1; i <= 20; i++) frame(i * (1000 / 60));
	expect(num(el, "--companion-glow")).toBeGreaterThan(quiet);
	const loud = num(el, "--companion-glow");
	s.level(0);
	for (let i = 21; i <= 80; i++) frame(i * (1000 / 60));
	expect(num(el, "--companion-glow")).toBeLessThan(loud);
});

test("the body keeps moving with no level at all", () => {
	// The breath is the clock's, not the microphone's: an idle companion with a
	// closed microphone is still alive.
	const s = session("idle");
	const { container } = render(<Companion handle={s.handle} />);
	const el = body(container);
	frame(0);
	const first = el.style.getPropertyValue("--companion-tilt");
	for (let i = 1; i <= 90; i++) frame(i * (1000 / 60));
	expect(el.style.getPropertyValue("--companion-tilt")).not.toBe(first);
});

test("no level event and no frame re-renders anything", () => {
	// The whole reason the level is a subscription and the pose is a custom
	// property: this runs at 60 Hz for the length of a reading session.
	const s = session("listening");
	render(<Companion handle={s.handle} />);
	frame(0);
	const settled = s.renders;
	for (let i = 1; i <= 120; i++) {
		s.level(i % 2 === 0 ? 0.9 : 0.1);
		frame(i * (1000 / 60));
	}
	expect(s.renders).toBe(settled);
});

test("reduced motion keeps the body nearly still", () => {
	reducedMotion(true);
	const s = session("idle");
	const { container } = render(<Companion handle={s.handle} />);
	const el = body(container);
	let worst = 0;
	for (let i = 0; i <= 240; i++) {
		frame(i * (1000 / 60));
		worst = Math.max(worst, Math.abs(parseFloat(el.style.getPropertyValue("--companion-tilt"))));
	}
	expect(worst).toBeGreaterThan(0);
	expect(worst).toBeLessThan(0.3);
});

test("asleep shuts the eyes and settles the body", () => {
	const s = session("idle");
	const { container, rerender } = render(<Companion handle={s.handle} />);
	const el = body(container);
	frame(0);
	const awakeY = num(el, "--companion-sy");
	expect(num(el, "--companion-eye")).toBeGreaterThan(0.9);

	rerender(<Companion handle={s.handle} rest />);
	// Past the settle ramp.
	for (let i = 1; i <= 120; i++) frame(i * (1000 / 60));
	expect(num(el, "--companion-eye")).toBe(0);
	expect(num(el, "--companion-sy")).toBeLessThan(awakeY);
	expect(num(el, "--companion-sx")).toBeGreaterThan(1);
});

test("unmounting takes the subscription and the loop with it", () => {
	const s = session("listening");
	const view = render(<Companion handle={s.handle} />);
	frame(0);
	view.unmount();
	expect(s.unsubscribed).toBe(1);
	expect(s.envelopeOff).toBe(1);
	expect(cancelled.length).toBeGreaterThanOrEqual(1);
});

test("a tap opens the call, and the next one ends it", () => {
	const idle = session("idle");
	const first = render(<Companion handle={idle.handle} />);
	fireEvent.click(first.container.querySelector("button")!);
	expect(idle.calls).toEqual(["start"]);

	const live = session("speaking");
	const second = render(<Companion handle={live.handle} />);
	fireEvent.click(second.container.querySelector("button")!);
	expect(live.calls).toEqual(["stop"]);
});

// The mouth's source, which is the whole of what the envelope changed. The
// frame clock has to be the same clock the subscription stamps arrivals on, so
// these drive frames from `performance.now()` rather than from zero.
function speak(values: number[], startsInMs: number) {
	const s = session("speaking");
	const view = render(<Companion handle={s.handle} />);
	const envelope: SpeechEnvelope = {
		utterance: 1,
		sentence: 0,
		startsInMs,
		windowMs: 25,
		values,
	};
	const at = performance.now();
	s.envelope(envelope);
	return { s, el: body(view.container), startAt: at + startsInMs };
}

test("speaking draws the mouth from the voice and not from the microphone", () => {
	// A loud room and a silent sentence: the mouth stays shut. This is the case
	// the envelope exists for — the microphone is open through the whole call,
	// so during an answer it is carrying whoever else is in the room.
	const quiet = speak(new Array(40).fill(0), 400);
	quiet.s.level(1);
	for (let i = 0; i <= 30; i++) frame(quiet.startAt + i * 16);
	expect(num(quiet.el, "--companion-mouth-open")).toBe(0);

	// And the other way round: a silent room and a loud sentence opens it.
	const loud = speak(new Array(40).fill(1), 400);
	loud.s.level(0);
	for (let i = 0; i <= 30; i++) frame(loud.startAt + i * 16);
	expect(num(loud.el, "--companion-mouth-open")).toBeGreaterThan(0.6);
});

test("the sentence is not read before it is heard", () => {
	const later = speak(new Array(40).fill(1), 400);
	// Frames inside the delay: the audio has not started, so neither has the
	// mouth.
	for (let i = 0; i <= 10; i++) frame(later.startAt - 400 + i * 16);
	expect(num(later.el, "--companion-mouth-open")).toBe(0);
});

test("the body dips and comes back at the start of a sentence", () => {
	// A silent sentence, so the only thing moving the body is the bounce. Every
	// 10 ms across it: the dip and the overshoot are 120 ms end to end, and four
	// stamps would land between them as easily as on them.
	const s = speak(new Array(40).fill(0), 400);
	const sy: number[] = [];
	for (let i = -5; i <= 40; i++) {
		frame(s.startAt + i * 10);
		sy.push(num(s.el, "--companion-sy"));
	}
	const before = sy[0]!;
	expect(Math.min(...sy)).toBeLessThan(before * 0.99);
	expect(Math.max(...sy)).toBeGreaterThan(before * 1.005);
	// And it is over: the body is back where it was.
	expect(sy[sy.length - 1]!).toBeCloseTo(before, 2);
});

test("a barge-in takes the queued sentence away", () => {
	const s = speak(new Array(40).fill(1), 400);
	s.s.envelope(null);
	for (let i = 0; i <= 30; i++) frame(s.startAt + i * 16);
	expect(num(s.el, "--companion-mouth-open")).toBe(0);
});

test("a pose crossfades over the live figure, holds through a gap, and speaking ends it", () => {
	const s = session("thinking");
	const view = render(<Companion handle={s.handle} attention="work" work="read" />);
	const figure = liveFigure(view.container);
	expect(shownPose(view.container)).toBe("read");
	// The live body, tuft and face go out together under it.
	expect(figure.className).toContain("opacity-0");
	expect(poseImage(view.container, "read").className).toContain("opacity-100");
	expect(poseImage(view.container, "type").className).toContain("opacity-0");

	// Reading to typing is a direct crossfade between the two pictures.
	view.rerender(<Companion handle={s.handle} attention="work" work="type" />);
	expect(shownPose(view.container)).toBe("type");
	expect(poseImage(view.container, "read").className).toContain("opacity-0");

	// The background run done and the front not yet talking: listening holds it.
	view.rerender(<Companion handle={session("listening").handle} attention="reader" work="type" />);
	expect(shownPose(view.container)).toBe("type");

	// Speaking puts the live figure back at once.
	view.rerender(<Companion handle={session("speaking").handle} attention="reader" work="type" />);
	expect(shownPose(view.container)).toBe(null);
	expect(liveFigure(view.container).className).toContain("opacity-100");
});

test("drawn poses keep animating their pose layer over frames", () => {
	const s = session("thinking");
	const { container } = render(<Companion handle={s.handle} attention="work" work="type" />);
	const layer = container.querySelector("[data-companion-pose-layer]") as HTMLElement;
	expect(layer).toBeTruthy();
	frame(0);
	const tilt0 = layer.style.getPropertyValue("--companion-pose-tilt");
	const sy0 = layer.style.getPropertyValue("--companion-pose-sy");
	expect(tilt0).toMatch(/deg$/);
	expect(Number.isFinite(Number(sy0))).toBe(true);
	for (let i = 1; i <= 40; i++) frame(i * 25);
	expect(layer.style.getPropertyValue("--companion-pose-tilt")).not.toBe(tilt0);
	expect(layer.style.getPropertyValue("--companion-pose-sy")).not.toBe(sy0);
});

// The case (docs/68). Beside an open book the breath loop never starts, so the
// reach has to bring a frame loop of its own — and hand the body back upright
// when the case is down.
test("a call beside a book moves the face, and hanging up puts the resting pose back", () => {
	// The corner passes `still={inReader && !live}` (CompanionCorner): a live call
	// runs the loop even in the reader, and the end of it makes the body still.
	const s = session("speaking");
	const view = render(<Companion handle={s.handle} still={false} />);
	frame(0);
	frame(400);
	const el = body(view.container);
	expect(el.style.getPropertyValue("--companion-mouth-open")).not.toBe("");
	view.rerender(<Companion handle={s.handle} still />);
	for (const name of ["--companion-mouth-open", "--companion-gx", "--companion-sx", "--companion-tilt"]) {
		expect(el.style.getPropertyValue(name)).toBe("");
	}
	// And the loop that wrote them is cancelled, not left to write them again.
	expect(cancelled.length).toBeGreaterThan(0);
});

test("a still body goes with the case and comes back", () => {
	const s = session("idle");
	const reach = { w: 0 };
	const view = render(<Companion handle={s.handle} still reach={reach} reaching />);
	const el = body(view.container);
	let t = performance.now();
	const run = (frames: number) => {
		for (let i = 0; i < frames; i++) {
			t += 16;
			frame(t);
		}
	};

	// Nothing has moved yet: the reach is zero and the pose is the default.
	run(2);
	expect(num(el, "--companion-gx")).toBeCloseTo(0, 3);

	reach.w = 1;
	run(40);
	// Eyes down at the case on the lower left, and the body leaning over it.
	expect(num(el, "--companion-gx")).toBeLessThan(-0.4);
	expect(num(el, "--companion-gy")).toBeGreaterThan(0.4);
	expect(Number.parseFloat(el.style.getPropertyValue("--companion-tilt"))).toBeLessThan(-2);

	// The case is down: the corner drops the reach and stops asking.
	reach.w = 0;
	view.rerender(<Companion handle={s.handle} still reach={reach} reaching={false} />);
	run(80);
	expect(num(el, "--companion-gx")).toBe(0);
	expect(num(el, "--companion-gy")).toBe(0);
	expect(Number.parseFloat(el.style.getPropertyValue("--companion-tilt"))).toBe(0);
});

test("a body with a loop of its own reads the reach on its own frames", () => {
	const s = session("idle");
	const reach = { w: 0 };
	const { container } = render(<Companion handle={s.handle} reach={reach} reaching />);
	const el = body(container);
	let t = performance.now();
	const run = (frames: number) => {
		for (let i = 0; i < frames; i++) {
			t += 16;
			frame(t);
		}
	};
	run(10);
	const straight = Number.parseFloat(el.style.getPropertyValue("--companion-tilt"));
	reach.w = 1;
	run(20);
	expect(num(el, "--companion-gx")).toBeLessThan(-0.4);
	expect(Number.parseFloat(el.style.getPropertyValue("--companion-tilt"))).toBeLessThan(straight - 2);
});
