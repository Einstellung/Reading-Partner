// The pose layer's arithmetic: which act is which picture, how long a pose
// holds through a gap, and where each picture stands so its body lands on the
// live body's.
import { expect, test } from "bun:test";

import {
	LIVE_BODY_CIRCLE,
	LIVE_BODY_RASTER_PX,
	NO_POSE,
	POSE_FADE_IN,
	POSE_FADE_OUT,
	POSE_IN_MS,
	POSE_LINGER_MS,
	POSE_OUT_MS,
	POSE_REDUCED_MS,
	POSE_SOURCE,
	holdPose,
	poseEndsAt,
	poseFor,
	poseRect,
	workKindOf,
	NARRATE_MOUTH,
	NARRATE_OPEN_FROM,
	NARRATE_OPEN_FULL,
	narrateMouth,
	narrateMouthMix,
	narratePatch,
	pictureShown,
	poseMotion,
	type Picture,
	type Pose,
} from "../../../../src/ui/components/companion/pose";
import { runningOf } from "../../../../src/soul/voice/live/call";
import { FACE, MOUTH_MIN_OPEN } from "../../../../src/ui/components/companion/companion-motion";

const POSES: Picture[] = ["think", "type", "read"];

test("thinking and working are poses; resting, listening and speaking are the live body", () => {
	expect(poseFor("think", "type")).toBe("think");
	expect(poseFor("think", "read")).toBe("think");
	expect(poseFor("check", "type")).toBe("type");
	expect(poseFor("check", "read")).toBe("read");
	for (const act of ["rest", "listen", "speak"] as const) {
		expect(poseFor(act, "type")).toBe(null);
		expect(poseFor(act, "read")).toBe(null);
	}
});

test("tools that read material read; every other tool types", () => {
	expect(workKindOf("read_pages")).toBe("read");
	expect(workKindOf("read_paper")).toBe("read");
	expect(workKindOf("read_supplement")).toBe("read");
	// Looking things up is work at the laptop, not reading.
	for (const tool of ["search_book", "search_paper", "search_topic", "web_search", "find_paper"]) {
		expect(workKindOf(tool)).toBe("type");
	}
	// Notes and highlights about the material are not the material.
	expect(workKindOf("read_note")).toBe("type");
	expect(workKindOf("delegate")).toBe("type");
	// Speaking a result aloud is not reading material.
	expect(workKindOf("read_out")).toBe("type");
	expect(workKindOf(null)).toBe("type");
});

test("a call reports the tool its latest running task is in", () => {
	const tools: Record<string, string> = { a: "search_book", b: "read_pages" };
	const toolOf = (id: string) => tools[id] ?? null;
	expect(runningOf([], toolOf)).toEqual({ running: 0, tool: null });
	expect(
		runningOf(
			[
				{ runId: "a", state: "running" },
				{ runId: "b", state: "running" },
				{ runId: "c", state: "done" },
			],
			toolOf,
		),
	).toEqual({ running: 2, tool: "read_pages" });
	expect(runningOf([{ runId: "z", state: "running" }], toolOf)).toEqual({ running: 1, tool: null });
});

test("a pose holds through a gap in the work, and speaking or going idle ends it at once", () => {
	let s = holdPose(NO_POSE, "check", "type", 1_000);
	expect(s.pose).toBe("type");
	// A tool back, the front not yet talking: still typing.
	s = holdPose(s, "listen", "type", 1_000 + POSE_LINGER_MS - 1);
	expect(s.pose).toBe("type");
	expect(poseEndsAt(s, "listen", "type")).toBe(1_000 + POSE_LINGER_MS);
	// The next tool before the hold ran out: the hold is renewed.
	s = holdPose(s, "check", "read", 1_000 + POSE_LINGER_MS - 1);
	expect(s.pose).toBe("read");
	expect(poseEndsAt(s, "check", "read")).toBe(null);
	expect(holdPose(s, "speak", "read", 1_001 + POSE_LINGER_MS).pose).toBe(null);
	expect(holdPose(s, "rest", "read", 1_001 + POSE_LINGER_MS).pose).toBe(null);
	// A gap longer than the hold gives the live body back.
	expect(holdPose(s, "listen", "read", 1_000 + 3 * POSE_LINGER_MS).pose).toBe(null);
});

test("the model's step between two tools keeps the working pose, not thinking", () => {
	let s = holdPose(NO_POSE, "check", "read", 1_000);
	s = holdPose(s, "think", "read", 1_500);
	expect(s.pose).toBe("read");
	expect(poseEndsAt(s, "think", "read")).toBe(1_000 + POSE_LINGER_MS);
	// Thinking for longer than the hold is thinking.
	expect(holdPose(s, "think", "read", 1_000 + POSE_LINGER_MS).pose).toBe("think");
	// Thinking first and then a tool is a tool at once.
	expect(holdPose(holdPose(NO_POSE, "think", "type", 0), "check", "type", 10).pose).toBe("type");
});

test("the fade classes say the fade's numbers", () => {
	expect(POSE_IN_MS).toBe(300);
	expect(POSE_OUT_MS).toBe(250);
	expect(POSE_FADE_IN).toContain(`duration-${POSE_IN_MS}`);
	expect(POSE_FADE_IN).toContain("ease-out");
	expect(POSE_FADE_OUT).toContain(`duration-${POSE_OUT_MS}`);
	expect(POSE_FADE_IN).toContain(`motion-reduce:duration-${POSE_REDUCED_MS}`);
	expect(POSE_FADE_OUT).toContain(`motion-reduce:duration-${POSE_REDUCED_MS}`);
});

test("every pose's body lands on the live body, whatever size it was drawn at", () => {
	const live = {
		cx: LIVE_BODY_CIRCLE.cx / LIVE_BODY_RASTER_PX,
		cy: LIVE_BODY_CIRCLE.cy / LIVE_BODY_RASTER_PX,
		r: LIVE_BODY_CIRCLE.r / LIVE_BODY_RASTER_PX,
	};
	for (const pose of POSES) {
		const { body, crop } = POSE_SOURCE[pose];
		const box = poseRect(pose);
		const unit = box.width / (crop.right - crop.left + 1);
		expect(box.height / (crop.bottom - crop.top + 1)).toBeCloseTo(unit, 9);
		expect(box.left + (body.cx - crop.left) * unit).toBeCloseTo(live.cx, 9);
		expect(box.top + (body.cy - crop.top) * unit).toBeCloseTo(live.cy, 9);
		expect(body.r * unit).toBeCloseTo(live.r, 9);
	}
	// The thinking picture was drawn about 5% larger; it is drawn smaller to match.
	const think = POSE_SOURCE.think.body.r / POSE_SOURCE.type.body.r;
	expect(think).toBeGreaterThan(1.03);
	expect(poseRect("think").width / (POSE_SOURCE.think.crop.right - POSE_SOURCE.think.crop.left + 1)).toBeLessThan(
		poseRect("type").width / (POSE_SOURCE.type.crop.right - POSE_SOURCE.type.crop.left + 1),
	);
});

test("no pose reaches so far past the body that a figure's own box loses it", () => {
	// The halo already reaches 16% past the box on every side, so whatever
	// holds the figure leaves that much room; the poses stay inside it.
	for (const pose of POSES) {
		const r = poseRect(pose);
		expect(r.left).toBeGreaterThan(-0.16);
		expect(r.top).toBeGreaterThan(-0.16);
		expect(r.left + r.width).toBeLessThan(1.16);
		expect(r.top + r.height).toBeLessThan(1.16);
	}
});

test("narrating is speaking with the book held; without the flag speaking is the live body", () => {
	expect(poseFor("speak", "type", true)).toBe("narrate");
	expect(poseFor("speak", "read", true)).toBe("narrate");
	expect(poseFor("speak", "read", false)).toBe(null);
	// The flag changes nothing but speaking.
	expect(poseFor("think", "type", true)).toBe("think");
	expect(poseFor("check", "read", true)).toBe("read");
	expect(poseFor("listen", "type", true)).toBe(null);
	expect(poseFor("rest", "type", true)).toBe(null);
});

test("narrating holds through the pause between sentences, and ends when the flag goes or Lumen rests", () => {
	let s = holdPose(NO_POSE, "speak", "type", 1_000, true);
	expect(s.pose).toBe("narrate");
	// Between two sentences: listening, then the front thinking.
	s = holdPose(s, "listen", "type", 1_200, true);
	expect(s.pose).toBe("narrate");
	expect(holdPose(s, "think", "type", 1_300, true).pose).toBe("narrate");
	expect(poseEndsAt(s, "listen", "type", true)).toBe(1_000 + POSE_LINGER_MS);
	// Speaking again renews it.
	s = holdPose(s, "speak", "type", 1_400, true);
	expect(s.until).toBe(1_400 + POSE_LINGER_MS);
	// Speaking without the flag is the live body at once, and so is resting.
	expect(holdPose(s, "speak", "type", 1_500, false).pose).toBe(null);
	expect(holdPose(s, "rest", "type", 1_500, true).pose).toBe(null);
	// Reading the next page while narrating is reading at once.
	expect(holdPose(s, "check", "read", 1_500, true).pose).toBe("read");
});

test("reading into narrating keeps the book still and fades only the mouth", () => {
	const shown = (pose: Pose | null) => POSES.filter((p) => pictureShown(p, pose));
	expect(shown("read")).toEqual(["read"]);
	expect(shown("narrate")).toEqual(["read"]);
	// Read -> narrate and back changes no picture layer: the mouth's layer is
	// the only one whose class changes.
	for (const p of POSES) expect(pictureShown(p, "read")).toBe(pictureShown(p, "narrate"));
	// From the live body or another pose, the book comes in as any pose does.
	expect(shown(null)).toEqual([]);
	expect(shown("type")).toEqual(["type"]);
	expect(shown("think")).toEqual(["think"]);
});

test("the narrating mouth sits on the reading picture's face, at the painted smile's size", () => {
	const m = narrateMouth();
	const read = poseRect("read");
	// Inside the reading picture, under its eyes and over its book.
	expect(m.cx).toBeGreaterThan(read.left + read.width * 0.45);
	expect(m.cx).toBeLessThan(read.left + read.width * 0.6);
	expect(m.y).toBeGreaterThan(read.top + read.height * 0.6);
	expect(m.y).toBeLessThan(read.top + read.height * 0.75);
	// In the live body's radii it is the measured ratio, whatever the box.
	const r = LIVE_BODY_CIRCLE.r / LIVE_BODY_RASTER_PX;
	expect(m.half / r).toBeCloseTo(NARRATE_MOUTH.halfWidth, 9);
	expect(m.stroke / r).toBeCloseTo(NARRATE_MOUTH.stroke, 9);
	expect(m.depth / r).toBeCloseTo(2 * NARRATE_MOUTH.sag, 9);
	// The painted smile is narrower than the live face's.
	expect(m.half).toBeLessThan(FACE.mouthWidth);
	// The opening is the live face's in shape, a little wider against its smile, and narrower than the smile.
	expect(NARRATE_MOUTH.openRy / NARRATE_MOUTH.openRx).toBeCloseTo(FACE.mouthOpenRy / FACE.mouthOpenRx, 1);
	expect(NARRATE_MOUTH.openRx / NARRATE_MOUTH.halfWidth).toBeGreaterThan(FACE.mouthOpenRx / FACE.mouthWidth);
	expect(NARRATE_MOUTH.openRx).toBeLessThan(NARRATE_MOUTH.halfWidth);
	// It grows down from the middle of the smile, not up between the eyes.
	expect(m.openY).toBeCloseTo(m.y + m.depth / 2, 9);
	expect(m.openDrop).toBeGreaterThan(0.5);
	// The patch over the smile covers the stroke, its ends and its sag, and stays on the face.
	const patch = narratePatch();
	const w = POSE_SOURCE.read.crop.right - POSE_SOURCE.read.crop.left + 1;
	const halfPct = (((NARRATE_MOUTH.halfWidth + NARRATE_MOUTH.stroke) * POSE_SOURCE.read.body.r) / w) * 100;
	expect(patch.rx * 0.7).toBeGreaterThan(halfPct);
	expect(patch.rx).toBeLessThan(20);
	expect(patch.ry).toBeLessThan(10);
});

test("the narrating mouth is the smile between words and opens on a syllable", () => {
	expect(narrateMouthMix(0)).toBe(0);
	// The least open a voiced mouth gets is still the smile.
	expect(narrateMouthMix(MOUTH_MIN_OPEN)).toBe(0);
	expect(narrateMouthMix(NARRATE_OPEN_FROM)).toBe(0);
	expect(narrateMouthMix(NARRATE_OPEN_FULL)).toBe(1);
	expect(narrateMouthMix(1)).toBe(1);
	expect(narrateMouthMix(Number.NaN)).toBe(0);
	let last = 0;
	for (let open = NARRATE_OPEN_FROM; open <= NARRATE_OPEN_FULL; open += 0.01) {
		const mix = narrateMouthMix(open);
		expect(mix).toBeGreaterThanOrEqual(last);
		last = mix;
	}
});

test("every drawn pose produces live motion that moves over time and damps under reduced motion", () => {
	const poses: Pose[] = ["think", "type", "read", "narrate"];
	for (const pose of poses) {
		const a = poseMotion(pose, 0, 0.2, 1, false);
		const b = poseMotion(pose, 900, 0.2, 1, false);
		const c = poseMotion(pose, 1800, 0.2, 1, false);
		expect(Math.abs(a.tiltDeg - b.tiltDeg) + Math.abs(b.tiltDeg - c.tiltDeg)).toBeGreaterThan(0.2);
		expect(Math.abs(a.scaleY - b.scaleY) + Math.abs(b.scaleY - c.scaleY)).toBeGreaterThan(0.005);

		// Reduced motion damps tilt and squash to a tenth.
		const fullMax = Math.max(...[0, 500, 1000, 1500, 2000].map((t) => Math.abs(poseMotion(pose, t, 0, 1, false).tiltDeg)));
		const redMax = Math.max(...[0, 500, 1000, 1500, 2000].map((t) => Math.abs(poseMotion(pose, t, 0, 1, true).tiltDeg)));
		expect(redMax).toBeLessThan(fullMax * 0.2);
	}
	// Narrating carries the sentence bounce and voice-reactive glow.
	const quiet = poseMotion("narrate", 400, 0, 1, false);
	const loud = poseMotion("narrate", 400, 0.9, 0.95, false);
	expect(loud.glow).toBeGreaterThan(quiet.glow);
	expect(loud.scaleY).not.toBeCloseTo(quiet.scaleY, 3);
});
