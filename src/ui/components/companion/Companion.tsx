// The companion (docs/45), with a body. A chubby round thing made of
// translucent blue-white light, a flame-shaped tuft curling off the top, two
// glossy deep-blue eyes and a closed-mouth smile, resting on the desk in a pool
// of its own light.
//
// Rendering and event binding only. Every number is companion-motion.ts, and the
// smoothing and the hold are still orb.ts — this replaces the drawn disc, not
// the arithmetic behind it.
//
// It performs acts rather than animating states: listen (watch you), think
// (quiet, the light inside a step brighter), check (work while a tool runs) and
// speak (look back and talk). Thinking and checking swap the whole live figure
// for a drawn pose — a paw under the cheek, typing, reading — crossfaded in over
// it (pose.ts). The act is the phase crossed with where the attention is, the
// eye direction and the three mouth shapes carry it, and one act dissolves into
// the next over ACT_EASE_MS. Nothing grows: the body is one size in one corner
// for the whole call.
//
// Four layers, back to front: the pool on the desk, the halo, the body raster
// with its tuft cut into a second raster, and the face as inline SVG. The face
// is SVG and not paint because a blink, a glance and a pair of shut eyes are
// three transforms on a path and three more pictures otherwise; the master was
// generated with the face left blank for exactly that reason.
//
// The tuft is the same generated image as the body, split across the stem's
// narrowest waist with a feather that composites back to the original alpha.
// It only ever rotates and scales about a pivot inside that band, where the two
// layers barely move relative to each other, so the seam never opens.
//
// One rAF loop writes CSS custom properties on one element. Nothing in the tree
// re-renders per frame — not for the level, which arrives ten times a second for
// the length of a call, and not for the breath, the blink or the gaze. The loop
// stops when the tab is hidden or the body has scrolled out of view, because a
// companion nobody can see is a companion nobody should be paying for.

import {
	forwardRef,
	useEffect,
	useRef,
	useState,
	type ComponentProps,
	type CSSProperties,
	type ReactNode,
} from "react";

import { Button } from "../ui/button";
import { cn } from "../lib/utils";
import {
	INITIAL_HOLD,
	ORB_LABEL,
	SILENCE_HOLD_MS,
	clampLevel,
	holdPhase,
	smoothLevel,
	type OrbPhase,
	type VoiceCallHandle,
} from "../orb/orb";
import {
	ACT_EASE_MS,
	bounceScaleY,
	FACE,
	GAZE_K_ACT,
	GAZE_RELEASE_MS,
	GAZE_ZERO,
	MOUTH_SHUT,
	REST_EASE_MS,
	actEase,
	actFor,
	actGaze,
	blendVisual,
	blinkOpenness,
	easeGaze,
	gazeToward,
	initBlink,
	companionVisual,
	mouthOpenness,
	stepBlink,
	stepMouth,
	wanderGaze,
	type Attention,
	type Gaze,
	type CompanionAct,
	type MouthState,
} from "./companion-motion";
import {
	ENVELOPE_EMPTY,
	clearEnvelope,
	levelFor,
	queueEnvelope,
	readEnvelope,
	type EnvelopeQueue,
} from "./envelope";
import {
	CASE_LOOK_K,
	caseLeanDeg,
	caseLookGaze,
	easeToward,
	type CaseReach,
} from "./case-motion";
import {
	NARRATE_INK,
	POSE_FADE_IN,
	POSE_FADE_OUT,
	POSE_IN_MS,
	narrateMouth,
	narrateMouthMix,
	narratePatch,
	pictureShown,
	poseMotion,
	poseRect,
	type MouthShape,
	type Picture,
	type Pose,
	type WorkKind,
} from "./pose";
import { usePose } from "./use-pose";
import bodyUrl from "./companion-body.webp";
import caseUrl from "./companion-case.webp";
import poseNarrateUrl from "./companion-pose-narrate.webp";
import poseReadUrl from "./companion-pose-read.webp";
import poseThinkUrl from "./companion-pose-think.webp";
import poseTypeUrl from "./companion-pose-type.webp";
import tuftUrl from "./companion-tuft.webp";

// A gaze as it has to be written for a body that is drawn in a mirror, so that
// what lands on screen still points where it was aimed.
function throughMirror(gaze: Gaze, mirrored: boolean): Gaze {
	return mirrored ? { x: -gaze.x, y: gaze.y } : gaze;
}

// The face, in the SVG's own 1000-unit box. Kept here rather than in the markup
// so the two eyes and the four transforms below all read the same numbers.
const BOX = 1000;
const EYE_CX = FACE.centreX * BOX;
const EYE_CY = FACE.centreY * BOX;
const EYE_DX = FACE.spread * BOX;
const EYE_RX = FACE.eyeRx * BOX;
const EYE_RY = FACE.eyeRy * BOX;
const IRIS_TX = FACE.irisTravelX * EYE_RX;
const IRIS_TY = FACE.irisTravelY * EYE_RY;
const FACE_TX = FACE.faceTravelX * BOX;
const FACE_TY = FACE.faceTravelY * BOX;

// How often the pointer's position is re-measured against the body's box. A
// pointermove can arrive on every frame and getBoundingClientRect on every one
// of them is a layout per frame for a glance.
const RECT_STALE_MS = 500;

// Every property the loop writes inline, over the root's resting defaults.
const LOOP_PROPERTIES = [
	"--companion-sx",
	"--companion-sy",
	"--companion-glow",
	"--companion-core",
	"--companion-pool",
	"--companion-pool-x",
	"--companion-tuft-y",
	"--companion-eye",
	"--companion-eye-scale",
	"--companion-gx",
	"--companion-gy",
	"--companion-mouth-curve",
	"--companion-mouth-mix",
	"--companion-mouth-open",
	"--companion-x",
	"--companion-y",
	"--companion-tilt",
	"--companion-tuft-lean",
] as const;

// Each pose's picture and its box over the body, as percentages of the figure's
// square: the picture's round body lands on the live one's.
const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
const pictureBox = (picture: Picture): CSSProperties => {
	const r = poseRect(picture);
	return { left: pct(r.left), top: pct(r.top), width: pct(r.width), height: pct(r.height) };
};
const POSES: { picture: Picture; src: string; box: CSSProperties }[] = (
	[
		["think", poseThinkUrl],
		["type", poseTypeUrl],
		["read", poseReadUrl],
	] as const
).map(([picture, src]) => ({ picture, src, box: pictureBox(picture) }));

// Narrating: the reading picture's own painted smile is the closed mouth, so
// between words the face is the approved picture to the pixel. Opening, the
// mouthless picture fades in over the skin where the smile was (pose.ts
// narratePatch) as the round opening fades in on it: the painted smile and the
// opening crossfade on the one mix number, as the live face's drawn smile and
// opening do. A drawn copy of the smile never matched the painted stroke's soft
// edge at call-screen size.
const PATCH = narratePatch();
const PATCH_MASK = `radial-gradient(${PATCH.rx.toFixed(2)}% ${PATCH.ry.toFixed(2)}% at ${PATCH.x.toFixed(2)}% ${PATCH.y.toFixed(2)}%, #000 70%, transparent 100%)`;
const NARRATE_PATCH_STYLE: CSSProperties = {
	...pictureBox("read"),
	maskImage: PATCH_MASK,
	WebkitMaskImage: PATCH_MASK,
	opacity: "var(--companion-mouth-mix)",
};
const NARRATE_SHAPE = narrateMouth();
const NARRATE_MOUTH_INK: MouthInk = {
	stroke: "none",
	fill: "url(#companion-narrate-open)",
	strokeAlpha: 0,
	fillAlpha: 1,
};
// The live face's mouth, in the same terms.
const LIVE_SHAPE: MouthShape = {
	cx: FACE.centreX,
	y: FACE.mouthY,
	half: FACE.mouthWidth,
	depth: FACE.smileDepth,
	stroke: 9 / BOX,
	openRx: FACE.mouthOpenRx,
	openRy: FACE.mouthOpenRy,
	openY: FACE.mouthY,
	openDrop: 0.3,
};
const LIVE_MOUTH_INK: MouthInk = { stroke: "#152a86", fill: "#152a86", strokeAlpha: 0.82, fillAlpha: 0.86 };

// Only the two mouth numbers the narrating mouth moves, written on its own
// layer, and only when the text would change: most frames between words
// write nothing.
const NARRATE_PROPERTIES = ["--companion-mouth-mix", "--companion-mouth-open"] as const;
const POSE_PROPERTIES = [
	"--companion-pose-sx",
	"--companion-pose-sy",
	"--companion-pose-x",
	"--companion-pose-y",
	"--companion-pose-tilt",
] as const;
function putProperty(target: HTMLElement, name: string, value: number): void {
	const text = value.toFixed(3);
	if (target.style.getPropertyValue(name) !== text) target.style.setProperty(name, text);
}

export interface CompanionProps extends Omit<ComponentProps<"button">, "children"> {
	handle: VoiceCallHandle;
	attention?: Attention;
	work?: WorkKind;
	narrating?: boolean;
	rest?: boolean;
	className?: string;
	still?: boolean;
	reach?: CaseReach;
	reaching?: boolean;
	mirrored?: boolean;
	onActivate?: () => void;
	label?: string;
	overlay?: ReactNode;
	portrait?: boolean;
}

export const Companion = forwardRef<HTMLButtonElement, CompanionProps>(function Companion({
	handle,
	// Where the soul's attention is (docs/66). It splits thinking into two acts:
	// looking up with the attention on the reader, and glancing down at the
	// desk with it on the work.
	attention = "reader",
	// What the work looks like while the attention is on it: typing, or reading
	// material (pose.ts READING_TOOLS).
	work = "type",
	// The call is reading a book aloud (docs/reading/688): speaking holds the
	// book with a live mouth on it instead of going back to the live body. The
	// read_aloud mode sets it through the call (call-host.ts setCallNarrating).
	narrating = false,
	// Asleep. Not an OrbPhase: the voice pipeline never reports it (companion-motion.ts),
	// so it comes in as its own input and nothing is wired to it yet.
	rest = false,
	// The body's box, as the caller's own classes. Everything inside is a
	// percentage of it — the same component is the small one in the corner of
	// a screen and the big one in the middle of a call.
	className,
	// No loop at all: the resting pose the custom-property defaults already
	// paint, and nothing moving on top of it. This is what the corner wears
	// beside an open book (docs/68) — a body breathing next to the text is a
	// second thing to read.
	still = false,
	// Pulling the case out from behind itself and setting it down (docs/68).
	// `reach` is how much of that act the body is in, written by the corner's
	// own loop and read here every frame; `reaching` is only whether that loop
	// is running, which is what a still body needs to know to start one of its
	// own. `still` does not stop it: the loop is the breath, and this is an act.
	reach,
	reaching = false,
	// Whether something above is drawing the body in a mirror — which the
	// corner does when it is docked at the left edge (CompanionCorner). Everything
	// scripted is mirrored with it and right to be: the glance at the case
	// follows the case. The pointer is the one thing that is not in the picture,
	// so the gaze that goes to it is turned back over here.
	mirrored = false,
	// What a press does, where that is not starting and stopping a call. The
	// corner wires it to opening the companion's conversation (docs/68); the call is
	// started from there and ended by the hang-up on the body.
	onActivate,
	// The button's accessible name, where the call's four phases are not what
	// the press means.
	label,
	// Drawn inside the button, over the body: the corner's count badge.
	overlay,
	portrait = false,
	...trigger
}, ref) {
	const phase = useHeldPhase(handle.phase);
	const pose = usePose(actFor(phase, attention), work, narrating);
	// Once a pose has come all the way in, the live figure underneath stops
	// writing its own face/tuft transforms, while the loop keeps driving the
	// pose layer's breathing/sway/typing motion and the desk light pool.
	const coveredRef = useRef(false);
	const poseRef = useRef<Pose | null>(pose);
	poseRef.current = pose;
	const poseLayerRef = useRef<HTMLSpanElement>(null);
	const narratingRef = useRef(false);
	const narrateRef = useRef<HTMLSpanElement>(null);
	const syncRef = useRef<() => void>(() => {});
	useEffect(() => {
		narratingRef.current = pose === "narrate";
		// A mouth that leaves goes out as the smile, and the next one comes in as it.
		if (pose !== "narrate") {
			for (const name of NARRATE_PROPERTIES) narrateRef.current?.style.removeProperty(name);
		}
		if (pose === null) {
			coveredRef.current = false;
			for (const name of POSE_PROPERTIES) poseLayerRef.current?.style.removeProperty(name);
			syncRef.current();
			return;
		}
		syncRef.current();
		const id = setTimeout(() => {
			coveredRef.current = true;
			syncRef.current();
		}, POSE_IN_MS);
		return () => clearTimeout(id);
	}, [pose]);

	const rootRef = useRef<HTMLSpanElement>(null);
	const phaseRef = useRef<OrbPhase>(phase);
	phaseRef.current = phase;
	const attentionRef = useRef<Attention>(attention);
	attentionRef.current = attention;
	const restRef = useRef(rest);
	restRef.current = rest;
	const targetRef = useRef(0);
	const levelRef = useRef(0);
	const restMixRef = useRef(rest ? 1 : 0);
	const gazeRef = useRef<Gaze>(GAZE_ZERO);
	// The corner's reach, for the loop to read. Absent everywhere but the corner.
	const reachRef = useRef<CaseReach | undefined>(reach);
	reachRef.current = reach;
	// Where a still body's eyes and lean are, between the runs of the one rAF
	// that paints them.
	const mirroredRef = useRef(mirrored);
	mirroredRef.current = mirrored;
	const stillGazeRef = useRef<Gaze>(GAZE_ZERO);
	const stillLeanRef = useRef(0);

	const subscribe = handle.subscribeLevel;
	const subscribeEnvelope = handle.subscribeEnvelope;

	useEffect(() => {
		const el = rootRef.current;
		if (!el) return;
		// A still body never starts the loop. The custom-property defaults on the
		// root are the resting pose, so leaving them alone is the pose — and a
		// body that was running (a call beside a book, just hung up) has what the
		// loop wrote taken off, back to those defaults.
		if (still) {
			for (const name of LOOP_PROPERTIES) el.style.removeProperty(name);
			for (const name of POSE_PROPERTIES) poseLayerRef.current?.style.removeProperty(name);
			return;
		}

		const reduced =
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;

		const unsubscribe = subscribe((value) => {
			targetRef.current = clampLevel(value);
		});

		// The voice's own shape, one sentence at a time and ahead of being heard
		// (docs/45). Stamped on arrival, which is where the native clock and this
		// one meet; `null` is a barge-in or the end of the call, and what was
		// queued for it will never be spoken.
		let envelope: EnvelopeQueue = ENVELOPE_EMPTY;
		let bounceAt = -Infinity;
		const unsubscribeEnvelope = subscribeEnvelope((event) => {
			envelope =
				event === null
					? clearEnvelope(envelope)
					: queueEnvelope(envelope, event, performance.now());
		});

		// Where the pointer last was, in client coordinates, and when. Null until
		// something has moved: a touch device that never hovers leaves the gaze
		// wandering, which is the right answer for it.
		let pointer: { x: number; y: number } | null = null;
		let pointerAt = -Infinity;
		const onPointer = (event: PointerEvent) => {
			pointer = { x: event.clientX, y: event.clientY };
			pointerAt = performance.now();
		};
		window.addEventListener("pointermove", onPointer, { passive: true });

		let rect = el.getBoundingClientRect();
		let rectAt = -Infinity;

		let blink = initBlink(performance.now(), Math.random);
		let mouth: MouthState = MOUTH_SHUT;
		let frame = 0;
		let last = -1;
		// The act on screen, the one it is coming from, and when each began. The
		// outgoing act goes on running on its own clock for the length of the
		// crossfade, so a body caught mid-sway does not jump to the sway's zero
		// on its way out.
		let shown: CompanionAct = actFor(phaseRef.current, attentionRef.current);
		let leaving: CompanionAct = shown;
		let actAt = -1;
		let leavingAt = -1;

		const draw = (now: number) => {
			frame = requestAnimationFrame(draw);
			const dt = last < 0 ? 0 : now - last;
			last = now;
			const act = actFor(phaseRef.current, attentionRef.current);
			if (actAt < 0) {
				shown = act;
				leaving = act;
				actAt = now;
				leavingAt = now;
			} else if (act !== shown) {
				// A second change inside one crossfade leaves from wherever the
				// blend had got to in the act it was already leaving, which is the
				// one still on screen for most of it.
				leaving = shown;
				leavingAt = actAt;
				shown = act;
				actAt = now;
			}
			const actMs = now - actAt;
			const mix = actEase(actMs / ACT_EASE_MS);

			const voice = readEnvelope(envelope, now);
			envelope = voice.queue;
			if (voice.started) bounceAt = now;
			// Speaking reads the envelope; everything else reads the microphone. The
			// microphone is open through the whole call, so during an answer it is
			// the room and not the voice — a mouth on it would open at whoever is
			// nearest rather than at what the companion is saying.
			const source = levelFor(shown, targetRef.current, voice.level);
			levelRef.current = smoothLevel(levelRef.current, source, dt);
			mouth = stepMouth(mouth, shown, levelRef.current, now);

			// The narrating mouth, on its own layer. Under reduced motion it stays
			// the painted smile and only fades in and out with its layer.
			const narrate = narrateRef.current;
			if (narratingRef.current && !reduced && narrate) {
				const open = mouthOpenness(mouth, shown, levelRef.current, now);
				putProperty(narrate, "--companion-mouth-mix", narrateMouthMix(open));
				putProperty(narrate, "--companion-mouth-open", open);
			}
			// Keep every drawn pose alive with its own breathing, sway, typing
			// rhythm, or speaking bounce, synced with the desk light pool.
			const activePose = poseRef.current;
			const poseLayer = poseLayerRef.current;
			if (activePose && poseLayer) {
				const pm = poseMotion(activePose, now, levelRef.current, bounceScaleY(now - bounceAt, reduced), reduced);
				poseLayer.style.setProperty("--companion-pose-sx", pm.scaleX.toFixed(4));
				poseLayer.style.setProperty("--companion-pose-sy", pm.scaleY.toFixed(4));
				poseLayer.style.setProperty("--companion-pose-x", `${(pm.shiftX * 100).toFixed(3)}%`);
				poseLayer.style.setProperty("--companion-pose-y", `${(pm.shiftY * 100).toFixed(3)}%`);
				poseLayer.style.setProperty("--companion-pose-tilt", `${pm.tiltDeg.toFixed(3)}deg`);
				if (coveredRef.current) {
					el.style.setProperty("--companion-glow", pm.glow.toFixed(4));
					el.style.setProperty("--companion-pool", pm.poolOpacity.toFixed(4));
					el.style.setProperty("--companion-pool-x", pm.poolScaleX.toFixed(4));
					return;
				}
			} else if (coveredRef.current) {
				return;
			}

			blink = stepBlink(blink, now, Math.random);

			// Asleep eases in over its own ramp rather than cutting, so falling
			// asleep is a settle. dt and not a frame count: a loop that was paused
			// while the tab was hidden must not finish the ramp in one frame.
			const restTarget = restRef.current ? 1 : 0;
			const step = dt > 0 ? dt / REST_EASE_MS : 0;
			restMixRef.current +=
				Math.sign(restTarget - restMixRef.current) *
				Math.min(step, Math.abs(restTarget - restMixRef.current));

			if (now - rectAt > RECT_STALE_MS) {
				rect = el.getBoundingClientRect();
				rectAt = now;
			}
			// Only a body with nothing to do follows the pointer. In the four acts
			// the eye direction is the act — looking at the cursor while it was
			// meant to be looking up at a thought would be the wrong story told
			// louder.
			const following = shown === "rest" && pointer !== null && now - pointerAt < GAZE_RELEASE_MS;
			// The case being moved outranks all of it: the hands are on it, and
			// that is where the eyes are.
			const reachW = reachRef.current?.w ?? 0;
			const looking = reachW > 0;
			const target = looking
				? caseLookGaze(reachW)
				: shown !== "rest"
					? actGaze(shown)
					: following && pointer
						? throughMirror(
								gazeToward(
									pointer,
									{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
									rect.width / 2,
								),
								mirroredRef.current,
							)
						: reduced
							? GAZE_ZERO
							: wanderGaze(now);
			gazeRef.current = easeGaze(
				gazeRef.current,
				target,
				dt,
				looking ? CASE_LOOK_K : GAZE_K_ACT[shown],
			);

			const common = {
				level: levelRef.current,
				tMs: now,
				rest: restMixRef.current,
				eyeOpen: blinkOpenness(blink, now),
				gaze: gazeRef.current,
				mouthOpen: mouthOpenness(mouth, shown, levelRef.current, now),
				reduced,
			};
			const v =
				mix >= 1 || leaving === shown
					? companionVisual({ act: shown, elapsedMs: actMs, ...common })
					: blendVisual(
							companionVisual({ act: leaving, elapsedMs: now - leavingAt, ...common }),
							companionVisual({ act: shown, elapsedMs: actMs, ...common }),
							mix,
						);

			const set = (name: string, value: number) => el.style.setProperty(name, value.toFixed(4));
			set("--companion-sx", v.scaleX);
			set("--companion-sy", v.scaleY * bounceScaleY(now - bounceAt, reduced));
			set("--companion-glow", v.glow);
			set("--companion-core", v.core);
			set("--companion-pool", v.poolOpacity);
			set("--companion-pool-x", v.poolScaleX);
			set("--companion-tuft-y", v.tuftScaleY);
			set("--companion-eye", v.eyeOpen);
			set("--companion-eye-scale", v.eyeScale);
			set("--companion-gx", v.gaze.x);
			set("--companion-gy", v.gaze.y);
			set("--companion-mouth-curve", v.mouthCurve);
			set("--companion-mouth-mix", v.mouthMix);
			set("--companion-mouth-open", v.mouthOpen);
			el.style.setProperty("--companion-x", `${(v.shiftX * 100).toFixed(3)}%`);
			el.style.setProperty("--companion-y", `${(v.shiftY * 100).toFixed(3)}%`);
			// The lean over the case rides on top of the act's own tilt: it is a
			// body reaching past itself, not a fifth act.
			el.style.setProperty(
				"--companion-tilt",
				`${(v.tiltDeg + caseLeanDeg(reachW)).toFixed(3)}deg`,
			);
			el.style.setProperty("--companion-tuft-lean", `${v.tuftLeanDeg.toFixed(3)}deg`);
		};

		// The loop runs only while there is someone to see it. `last` is reset on
		// every resume, or the first frame back would carry the whole pause as its
		// dt and jump every smoothed value to its target at once.
		let visible = !document.hidden;
		let onScreen = true;
		const sync = () => {
			const shouldRun = visible && onScreen;
			if (shouldRun && frame === 0) {
				last = -1;
				frame = requestAnimationFrame(draw);
			} else if (!shouldRun && frame !== 0) {
				cancelAnimationFrame(frame);
				frame = 0;
			}
		};
		const onVisibility = () => {
			visible = !document.hidden;
			sync();
		};
		syncRef.current = sync;
		document.addEventListener("visibilitychange", onVisibility);

		const observer =
			typeof IntersectionObserver === "function"
				? new IntersectionObserver((entries) => {
						onScreen = entries.some((entry) => entry.isIntersecting);
						sync();
					})
				: null;
		observer?.observe(el);

		sync();

		return () => {
			unsubscribe();
			unsubscribeEnvelope();
			window.removeEventListener("pointermove", onPointer);
			document.removeEventListener("visibilitychange", onVisibility);
			observer?.disconnect();
			if (frame !== 0) cancelAnimationFrame(frame);
		};
	}, [still, subscribe, subscribeEnvelope]);

	// The reach, beside an open book. A still body has no loop to paint it, so
	// it brings its own rAF for as long as the case is moving and for the tail
	// the eyes and the lean take to come back; a body that is running a loop
	// only has the number read off it every frame.
	useEffect(() => {
		if (!still) return;
		const el = rootRef.current;
		if (!el) return;
		// The two are held outside the effect: it re-runs the moment the case
		// settles, and the eyes and the lean have to carry on back from where
		// they are rather than snap.
		if (!reaching && stillLeanRef.current === 0 && stillGazeRef.current === GAZE_ZERO) return;
		let last = performance.now();
		let frame = 0;
		const write = () => {
			el.style.setProperty("--companion-gx", stillGazeRef.current.x.toFixed(4));
			el.style.setProperty("--companion-gy", stillGazeRef.current.y.toFixed(4));
			el.style.setProperty("--companion-tilt", `${stillLeanRef.current.toFixed(3)}deg`);
		};
		const step = (now: number) => {
			const dt = now - last;
			last = now;
			const w = reachRef.current?.w ?? 0;
			const gaze = easeGaze(stillGazeRef.current, caseLookGaze(w), dt, CASE_LOOK_K);
			const lean = easeToward(stillLeanRef.current, caseLeanDeg(w), dt, CASE_LOOK_K);
			stillGazeRef.current = gaze;
			stillLeanRef.current = lean;
			// Back to the resting pose the defaults paint, exactly: a still body
			// left holding a thousandth of a degree is a body standing crooked.
			// Only once the case has stopped moving — the reach is nothing at
			// the start of a pull-out too, and a loop that gave up there would
			// never see the act it was started for.
			if (
				!reaching &&
				w === 0 &&
				Math.abs(gaze.x) < 0.002 &&
				Math.abs(gaze.y) < 0.002 &&
				Math.abs(lean) < 0.02
			) {
				stillGazeRef.current = GAZE_ZERO;
				stillLeanRef.current = 0;
				write();
				frame = 0;
				return;
			}
			write();
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		// Only the frame is dropped. The properties are left where they are:
		// this effect re-runs in the middle of the act, and zeroing them on the
		// way through would be one frame of a body snapping upright.
		return () => {
			if (frame !== 0) cancelAnimationFrame(frame);
		};
	}, [still, reaching]);

	const idle = handle.phase === "idle";

	return (
		<Button
			type="button"
			variant="link"
			size={null}
			aria-label={label ?? ORB_LABEL[phase]}
			onClick={onActivate ?? (() => (idle ? handle.start() : handle.stop()))}
			className={cn("relative block shrink-0", className)}
			ref={ref}
			{...trigger}
		>
			{/* Every custom property lives here and is inherited by all four
			    layers, so one element's style is the whole frame. The defaults are
			    the idle resting pose: nothing is ever painted unstyled. */}
			<span
				ref={rootRef}
				aria-hidden="true"
				// Named so the simulator bridge can read the properties back out of
				// a running app (scripts/ios-sim.sh eval), as data-orb was.
				data-companion=""
				className={cn(
					"pointer-events-none absolute block [--companion-core:0.42] [--companion-eye-scale:1] [--companion-eye:1] [--companion-glow:0.3] [--companion-gx:0] [--companion-gy:0] [--companion-mouth-curve:1] [--companion-mouth-mix:0] [--companion-mouth-open:0] [--companion-pool-x:1] [--companion-pool:0.42] [--companion-sx:1] [--companion-sy:1] [--companion-tilt:0deg] [--companion-tuft-lean:0deg] [--companion-tuft-y:1] [--companion-x:0%] [--companion-y:0%]",
					// Size from the moving height so the tuft has room throughout the transition.
					portrait
						? "left-1/2 top-[52%] aspect-square h-[101%] -translate-x-1/2 -translate-y-1/2"
						: "inset-[var(--companion-figure-inset,0px)]",
				)}
			>
				{/* The pool of light it is standing in. An ellipse under the body,
				    not a shadow: the light comes from the companion, so the desk is brighter
				    where it sits, not darker. A radial gradient and not a blur —
				    iOS WebKit clips a filter to the element's own box and the
				    blurred version is a hard-edged square (docs/pitfall/219). */}
				<span className="absolute bottom-[9%] left-1/2 h-[12%] w-[72%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,#7ba9ff,transparent)] [opacity:calc(var(--companion-pool)*0.62)] scale-x-(--companion-pool-x)" />
				{/* The halo. The level's second reading, the way the orb's was — but
				    not in the app's accent green: the companion is blue light, and the token
				    is the ink of a control. Faint on purpose. The page is paper, and
				    on paper a glow can only be a cool tint; anything strong enough to
				    read as light reads instead as a dirty ring. */}
				<span className="absolute inset-[-16%] rounded-full bg-[radial-gradient(circle,#8fb8ff_16%,transparent_60%)] [opacity:calc(var(--companion-glow)*0.34)] [scale:var(--companion-sx)_var(--companion-sy)]" />
				{/* The body group: one transform for the whole character, so the
				    tuft, the light inside it and the face all breathe together. */}
				<span data-companion-live="" className={cn("absolute inset-0 block transition-opacity", pose ? POSE_FADE_OUT : POSE_FADE_IN, "[transform-origin:50%_86%] translate-x-(--companion-x) translate-y-(--companion-y) rotate-(--companion-tilt) [scale:var(--companion-sx)_var(--companion-sy)] motion-reduce:rotate-0")}>
					{/* The tuft, above the body in paint order because that is how it
					    was cut. Its pivot is the middle of the feather band. */}
					<img
						src={tuftUrl}
						alt=""
						draggable={false}
						className="absolute inset-0 h-full w-full select-none [transform-origin:51%_22%] [transform:rotate(var(--companion-tuft-lean))_scaleY(var(--companion-tuft-y))]"
					/>
					<img src={bodyUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none" />
					{/* The core: the bright middle that says how hard it is working.
					    Screened over the body so it lights the paint rather than
					    covering it. */}
					<span className="absolute left-1/2 top-[54%] h-[46%] w-[46%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,#f6faff,transparent)] opacity-(--companion-core) mix-blend-screen" />
					<CompanionFace />
				</span>
				{/* The poses, over the live figure, which fades out under the one
				    that is in. Wrapped in one animated layer so breathing, sway,
				    typing bounce, and the narrating mouth move together in lockstep. */}
				<span
					ref={poseLayerRef}
					data-companion-pose-layer=""
					className="pointer-events-none absolute inset-0 block [--companion-pose-sx:1] [--companion-pose-sy:1] [--companion-pose-tilt:0deg] [--companion-pose-x:0%] [--companion-pose-y:0%] [transform-origin:50%_86%] translate-x-(--companion-pose-x) translate-y-(--companion-pose-y) rotate-(--companion-pose-tilt) [scale:var(--companion-pose-sx)_var(--companion-pose-sy)] motion-reduce:rotate-0"
				>
					{POSES.map(({ picture, src, box }) => {
						const shown = pictureShown(picture, pose);
						return (
							<img
								key={picture}
								src={src}
								alt=""
								draggable={false}
								decoding="async"
								data-companion-pose={picture}
								data-shown={shown ? "" : undefined}
								className={cn("absolute block max-w-none select-none transition-opacity", shown ? POSE_FADE_IN : POSE_FADE_OUT)}
								style={box}
							/>
						);
					})}
					{/* Narrating, over the reading picture, which stays: the skin
					    where the painted smile was, and the live mouth on it. Its two
					    mouth numbers are written here by the loop, over these
					    defaults, which are the smile. */}
					<span
						ref={narrateRef}
						data-companion-pose="narrate"
						data-shown={pose === "narrate" ? "" : undefined}
						className={cn(
							"absolute inset-0 block transition-opacity [--companion-mouth-curve:1] [--companion-mouth-mix:0] [--companion-mouth-open:0]",
							pose === "narrate" ? POSE_FADE_IN : POSE_FADE_OUT,
						)}
					>
						<img
							src={poseNarrateUrl}
							alt=""
							draggable={false}
							decoding="async"
							className="absolute block max-w-none select-none"
							style={NARRATE_PATCH_STYLE}
						/>
						<svg viewBox={`0 0 ${BOX} ${BOX}`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
							<defs>
								<linearGradient id="companion-narrate-open" x1={0} x2={0} y1={0} y2={1}>
									<stop offset={0} stopColor={NARRATE_INK.openTop} />
									<stop offset={1} stopColor={NARRATE_INK.openBottom} />
								</linearGradient>
							</defs>
							<Mouth shape={NARRATE_SHAPE} ink={NARRATE_MOUTH_INK} smile={false} />
						</svg>
					</span>
				</span>
			</span>
			{overlay}
		</Button>
	);
});

// The case (docs/68). A red dispatch box standing beside the companion in the same pool
// of light, not a thing in its hands: it is the box, and the companion is who tells you
// what is in it.
//
// The raster is cut out of the one generation where the two were drawn
// together, and its box is read off that same picture (case-box.ts) rather than
// written down here, so the corner reproduces the composition at any size: a
// little over half the body's height, leaning in over the body's lower left,
// feet on the same line. The rim light down its right side is the body's — it
// is why the two read as standing in one place, and why the cut keeps it.

/** The case itself, filling whatever box it is given (case-motion.ts sets it). */
export function CompanionCase() {
	return (
		<img
			src={caseUrl}
			alt=""
			draggable={false}
			className="absolute inset-0 h-full w-full select-none"
		/>
	);
}

// The face. Two eyes and a smile, over the blank body the master was generated
// with. Every transform below is written in the SVG's own user units rather than
// through `transform-box`, so nothing depends on how a WebKit build resolves a
// percentage origin inside an SVG.
function CompanionFace() {
	return (
		<svg
			viewBox={`0 0 ${BOX} ${BOX}`}
			className="absolute inset-0 h-full w-full overflow-visible"
			aria-hidden="true"
		>
			<defs>
				<radialGradient id="companion-iris" cx="38%" cy="28%" r="82%">
					<stop offset="0%" stopColor="#4f7ff5" />
					<stop offset="45%" stopColor="#1c33c8" />
					<stop offset="100%" stopColor="#0b1470" />
				</radialGradient>
				<linearGradient id="companion-sclera" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="#f9fcff" />
					<stop offset="100%" stopColor="#dce9ff" />
				</linearGradient>
			</defs>
			{/* The whole face slides a little with the gaze, which is what turns
			    two irises 2 px off centre into a head looking somewhere. */}
			<g
				style={{
					transform: `translate(calc(var(--companion-gx) * ${FACE_TX}px), calc(var(--companion-gy) * ${FACE_TY}px))`,
				}}
			>
				<Eye cx={EYE_CX - EYE_DX} />
				<Eye cx={EYE_CX + EYE_DX} />
				<Mouth shape={LIVE_SHAPE} ink={LIVE_MOUTH_INK} />
			</g>
		</svg>
	);
}

// The mouth, in three shapes and never a fourth: the closed smile, the flat
// line, and a small round opening. The two strokes crossfade into each other
// on one number and the round one fades in over both, because an open mouth is
// a hole and a hole is not a line.
//
// Three drawings and not one path squashed about its ends, which is what this
// was first: a scale of exactly zero is a singular matrix and the browser drops
// the element, and the non-scaling stroke that would have survived the squash
// takes its width in screen pixels, so the thinking mouth came out a slab.
//
// Not lip-sync. The level moves the height of the round mouth and nothing
// picks a shape per syllable (docs/66).
//
// The narrating mouth on the reading picture is the opening alone (`smile`
// false): its closed mouth is the painted smile (pose.ts).
interface MouthInk {
	stroke: string;
	fill: string;
	strokeAlpha: number;
	fillAlpha: number;
}

function Mouth({ shape, ink, smile = true }: { shape: MouthShape; ink: MouthInk; smile?: boolean }) {
	const cx = shape.cx * BOX;
	const y = shape.y * BOX;
	const half = shape.half * BOX;
	const flat = half * 0.82;
	const ry = shape.openRy * BOX;
	const openY = shape.openY * BOX;
	const open = `translate(0px, ${openY}px) scaleY(calc(0.24 + 0.76 * var(--companion-mouth-open))) translate(0px, ${-openY}px)`;
	return (
		<>
			{smile && (
				<>
					<path
						d={`M ${cx - half} ${y} Q ${cx} ${y + shape.depth * BOX} ${cx + half} ${y}`}
						fill="none"
						stroke={ink.stroke}
						strokeWidth={shape.stroke * BOX}
						strokeLinecap="round"
						style={{ opacity: `calc(${ink.strokeAlpha} * var(--companion-mouth-curve) * (1 - var(--companion-mouth-mix)))` }}
					/>
					<path
						d={`M ${cx - flat} ${y} L ${cx + flat} ${y}`}
						fill="none"
						stroke={ink.stroke}
						strokeWidth={shape.stroke * BOX}
						strokeLinecap="round"
						style={{
							opacity: `calc(${ink.strokeAlpha} * (1 - var(--companion-mouth-curve)) * (1 - var(--companion-mouth-mix)))`,
						}}
					/>
				</>
			)}
			<ellipse
				cx={cx}
				cy={openY + ry * shape.openDrop}
				rx={shape.openRx * BOX}
				ry={ry}
				fill={ink.fill}
				style={{ transform: open, opacity: `calc(${ink.fillAlpha} * var(--companion-mouth-mix))` }}
			/>
		</>
	);
}

// One eye. The open eye squashes to nothing as the lid comes down and the closed
// curve fades in under it, which is how a 2D rig blinks — the shut eye is a
// second drawing, not the same drawing at zero height.
function Eye({ cx }: { cx: number }) {
	// The lid and how wide the eye is held, about the eye's own centre: the two
	// multiply, so a blink during the wide-eyed listening act still shuts.
	const lid = `translate(${cx}px, ${EYE_CY}px) scale(var(--companion-eye-scale), calc(var(--companion-eye) * var(--companion-eye-scale))) translate(${-cx}px, ${-EYE_CY}px)`;
	const gaze = `translate(calc(var(--companion-gx) * ${IRIS_TX}px), calc(var(--companion-gy) * ${IRIS_TY}px))`;
	return (
		<>
			<g style={{ transform: lid }}>
				<ellipse cx={cx} cy={EYE_CY} rx={EYE_RX} ry={EYE_RY} fill="url(#companion-sclera)" />
				<g style={{ transform: gaze }}>
					<ellipse cx={cx} cy={EYE_CY} rx={EYE_RX * 0.88} ry={EYE_RY * 0.9} fill="url(#companion-iris)" />
					<ellipse cx={cx} cy={EYE_CY + EYE_RY * 0.06} rx={EYE_RX * 0.44} ry={EYE_RY * 0.46} fill="#070d4a" />
					{/* Two catchlights, one big and one small: one alone reads as a
					    highlight, two read as a wet eye. Cool near-white rather than
					    the pure article: a specular on blue glass is not neutral, and
					    the palette contract keeps flat white out of the UI
					    (tests/ui/components/paper-tint-contract.test.ts). */}
					<ellipse cx={cx - EYE_RX * 0.3} cy={EYE_CY - EYE_RY * 0.36} rx={EYE_RX * 0.26} ry={EYE_RY * 0.22} fill="#f7fbff" />
					<ellipse cx={cx + EYE_RX * 0.34} cy={EYE_CY + EYE_RY * 0.3} rx={EYE_RX * 0.13} ry={EYE_RY * 0.1} fill="#f7fbff" opacity={0.8} />
				</g>
				{/* The thin lighter rim the painting has around each eye. */}
				<ellipse
					cx={cx}
					cy={EYE_CY}
					rx={EYE_RX}
					ry={EYE_RY}
					fill="none"
					stroke="#eaf3ff"
					strokeWidth={5}
					opacity={0.75}
				/>
			</g>
			{/* Shut. Clamped by opacity's own range: this is 1 at a closed eye and
			    zero once the lid is a third of the way up. */}
			<path
				d={`M ${cx - EYE_RX} ${EYE_CY} Q ${cx} ${EYE_CY + EYE_RY * 0.42} ${cx + EYE_RX} ${EYE_CY}`}
				fill="none"
				stroke="#152a86"
				strokeWidth={9}
				strokeLinecap="round"
				style={{ opacity: "calc((0.35 - var(--companion-eye)) / 0.35)" }}
			/>
		</>
	);
}

// The phase the companion shows: the session's, except that it leaves `speaking` late
// (orb.ts). A handful of events in a call, so re-rendering on one is free.
function useHeldPhase(source: OrbPhase): OrbPhase {
	const [held, setHeld] = useState(INITIAL_HOLD);

	useEffect(() => {
		const next = holdPhase(held, source, Date.now());
		if (next !== held) {
			setHeld(next);
			return;
		}
		if (next.leftAt === null) return;
		const wait = Math.max(0, SILENCE_HOLD_MS - (Date.now() - next.leftAt));
		const timer = window.setTimeout(
			() => setHeld((state) => holdPhase(state, source, Date.now())),
			wait,
		);
		return () => window.clearTimeout(timer);
	}, [held, source]);

	return held.shown;
}
