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
	type Pose,
} from "../../../../src/ui/components/companion/pose";
import { runningOf } from "../../../../src/soul/voice/live/call";

const POSES: Pose[] = ["think", "type", "read"];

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
