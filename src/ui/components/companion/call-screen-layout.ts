import { PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "./phone-row";

// The wide character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export const PHONE_CIRCLE_MOTION = "motion-safe:duration-[360ms] motion-safe:ease-[cubic-bezier(.28,.72,.28,1.03)]";

export const PHONE_ART_INSET_PX = 1;
const PHONE_ART_PX = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
// Vertical bounds of the 512px artwork with room for the tuft and body as the
// companion's live poses move them.
const PAINT_TOP = 0.055;
const PAINT_BOTTOM = 0.947;
// Muse's call circle is about 40% of the screen's width, its top level with
// the corner keys and the name pill on its lower edge.
const CIRCLE_WIDTH = 0.4;
const CIRCLE_MIN_PX = 120;
const CIRCLE_MAX_PX = 176;
const ART_FILL = 0.85;
const PILL_OVERLAP_PX = 8;
// The in-call pill: two lines (16px + 14px) and its padding.
const PILL_PX = 42;
const ROOM_GAP_PX = 8;

export interface PhoneCallLayout {
	/** The halo's diameter and top. */
	circle: number;
	circleTop: number;
	/** The head's scale and shift from the idle avatar's place. */
	scale: number;
	dy: number;
	pillTop: number;
	/** Where Lumen's row or circle ends: a conversation under him keeps this much scroll room above its first row. */
	room: number;
}

/** Lumen on the phone: the idle head, or for the whole call the haloed circle grown in place. */
export function phoneCallLayout(live: boolean, viewportWidth: number): PhoneCallLayout {
	const circle = Math.min(CIRCLE_MAX_PX, Math.max(CIRCLE_MIN_PX, Math.round(viewportWidth * CIRCLE_WIDTH)));
	const circleTop = PHONE_KEY_TOP_PX;
	if (!live) return { circle, circleTop, scale: 1, dy: 0, pillTop: PHONE_KEY_TOP_PX + PHONE_TOUCH_PX - 8, room: PHONE_ROW_PX };
	const scale = ART_FILL * circle / ((PAINT_BOTTOM - PAINT_TOP) * PHONE_ART_PX);
	const artCenter = (PAINT_TOP + PAINT_BOTTOM) / 2 * PHONE_ART_PX - PHONE_ART_INSET_PX;
	const dy = circleTop + circle / 2 - PHONE_KEY_TOP_PX - artCenter * scale;
	const pillTop = circleTop + circle - PILL_OVERLAP_PX;
	return { circle, circleTop, scale, dy, pillTop, room: pillTop + PILL_PX + ROOM_GAP_PX };
}

export function wideCallLayout(keyboardCovered = 0) {
	const available = `calc(100dvh - max(env(safe-area-inset-bottom), ${keyboardCovered}px))`;
	const fitWidth = `max(0px, calc((${available} - var(--call-portrait-top) - ${NAME_ROOM} - 8rem) / ${PORTRAIT_HEIGHT_RATIO}))`;
	const portraitEnd = `calc(var(--call-portrait-top) + var(--call-portrait-height) + ${NAME_ROOM})`;
	return {
		"--call-portrait-top": PORTRAIT_TOP,
		"--call-portrait-width": `min(40dvh, 360px, 72vw, ${fitWidth})`,
		"--call-portrait-height": `calc(var(--call-portrait-width) * ${PORTRAIT_HEIGHT_RATIO})`,
		"--call-hero-height": portraitEnd,
	};
}
