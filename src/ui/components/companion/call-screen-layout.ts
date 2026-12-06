import { PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "./phone-row";
import { BAR_HEAD_TOP_PX, COMPACT_HEAD_PX, FREE_ROOM_PX } from "./lumen-stage";

// The wide character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export const CALL_CIRCLE_MOTION = "motion-safe:duration-[360ms] motion-safe:ease-[cubic-bezier(.28,.72,.28,1.03)]";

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
const WIDE_CIRCLE_PX = 180;
export const WIDE_KEY_TOP_PX = 10;
const ART_FILL = 0.85;
const PILL_OVERLAP_PX = 8;
// The call pill: one 16px line and its padding.
export const PHONE_CALL_PILL_PX = 28;
const ROOM_GAP_PX = 8;

// Muse's expanded card runs from the top of the screen to a little under half
// its height. Lumen stands in it whole and as large as fits, his live poses
// included: the tuft clear of the name pill, the body clear of the grab handle.
const CARD_HEIGHT = 0.45;
const CARD_MIN_PX = 300;
const CARD_PILL_AIR_PX = 6;
/** The grab handle's top, above the card's lower edge. */
export const PHONE_CARD_HANDLE_INSET_PX = 12;
const CARD_HANDLE_AIR_PX = 8;
const CARD_ART_MAX_WIDTH = 1.15;
const CARD_ROOM_GAP_PX = 12;
export const PHONE_CARD_RADIUS_PX = 28;

/**
 * The idle head, the haloed circle where a call starts, and the phone's
 * half-screen card.
 */
export type CallCircleStage = "idle" | "circle" | "card";

export function callCircleStage(live: boolean, expanded: boolean): CallCircleStage {
	if (!live) return "idle";
	return expanded ? "card" : "circle";
}

interface CallCircleLayout {
	/** The halo's diameter and top. */
	circle: number;
	circleTop: number;
	/** The head's scale and shift from the idle avatar's place. */
	scale: number;
	dy: number;
	pillTop: number;
	/** Where Lumen's row or circle ends, leaving scroll room above the first message. */
	room: number;
}

export interface PhoneCallLayout extends CallCircleLayout {
	/** The card's lower edge, below the top of the safe area. */
	cardBottom: number;
}

function circleLayout(live: boolean, circle: number, circleTop: number, idleRoom: number): CallCircleLayout {
	if (!live) return { circle, circleTop, scale: 1, dy: 0, pillTop: circleTop + PHONE_TOUCH_PX - 8, room: idleRoom };
	const scale = ART_FILL * circle / ((PAINT_BOTTOM - PAINT_TOP) * PHONE_ART_PX);
	const artCenter = (PAINT_TOP + PAINT_BOTTOM) / 2 * PHONE_ART_PX - PHONE_ART_INSET_PX;
	const dy = circle / 2 - artCenter * scale;
	const pillTop = circleTop + circle - PILL_OVERLAP_PX;
	return { circle, circleTop, scale, dy, pillTop, room: pillTop + PHONE_CALL_PILL_PX + ROOM_GAP_PX };
}

export function phoneCallLayout(stage: CallCircleStage, viewport: { width: number; height: number }): PhoneCallLayout {
	const circle = Math.min(CIRCLE_MAX_PX, Math.max(CIRCLE_MIN_PX, Math.round(viewport.width * CIRCLE_WIDTH)));
	const circleTop = PHONE_KEY_TOP_PX;
	const cardBottom = Math.max(CARD_MIN_PX, Math.round(viewport.height * CARD_HEIGHT));
	if (stage !== "card") return { ...circleLayout(stage === "circle", circle, circleTop, PHONE_ROW_PX), cardBottom };
	// The art's box spans -inset..side+inset of the head; the head scales from its top.
	const artTop = (scale: number) => PHONE_KEY_TOP_PX - PHONE_ART_INSET_PX * scale;
	// The pill moves to the top, centred on the corner keys.
	const pillTop = PHONE_KEY_TOP_PX + (PHONE_TOUCH_PX - PHONE_CALL_PILL_PX) / 2;
	const top = pillTop + PHONE_CALL_PILL_PX + CARD_PILL_AIR_PX;
	const bottom = cardBottom - PHONE_CARD_HANDLE_INSET_PX - CARD_HANDLE_AIR_PX;
	const paint = PAINT_BOTTOM - PAINT_TOP;
	const side = Math.min(viewport.width * CARD_ART_MAX_WIDTH, (bottom - top) / paint);
	const scale = side / PHONE_ART_PX;
	const dy = (top + bottom) / 2 - (PAINT_TOP + PAINT_BOTTOM) / 2 * side - artTop(scale);
	return { circle, circleTop, cardBottom, scale, dy, pillTop, room: cardBottom + CARD_ROOM_GAP_PX };
}

export function wideCircleLayout(live: boolean): CallCircleLayout {
	return circleLayout(live, WIDE_CIRCLE_PX, WIDE_KEY_TOP_PX, FREE_ROOM_PX);
}

/** The reader bar's head draws its art this far past each edge of its box. */
export const COMPACT_ART_INSET_PX = 2;
// In the reader bar a call grows the head by a quarter, about its own centre,
// so the halo stays over the bar and clear of the page's text.
const BAR_CALL_SCALE = 1.25;
/** The halo's light ring, past its edge. With it the halo still ends inside the bar. */
export const BAR_HALO_RING_PX = 1;

export interface BarCallLayout {
	/** The head's scale about its centre. */
	scale: number;
	/** The halo's diameter and top, from the head box's top. */
	halo: number;
	haloTop: number;
	/** The halo's scale: shrunk to the head's size and hidden outside a call. */
	haloScale: number;
	/** The halo's lower edge, its ring included, from the bar's top. */
	haloBottom: number;
}

export function barCallLayout(live: boolean): BarCallLayout {
	const art = (COMPACT_HEAD_PX + 2 * COMPACT_ART_INSET_PX) * BAR_CALL_SCALE;
	const halo = Math.round((PAINT_BOTTOM - PAINT_TOP) * art / ART_FILL);
	const haloTop = (COMPACT_HEAD_PX - halo) / 2;
	return {
		scale: live ? BAR_CALL_SCALE : 1,
		halo,
		haloTop,
		haloScale: live ? 1 : COMPACT_HEAD_PX / halo,
		haloBottom: BAR_HEAD_TOP_PX + haloTop + halo + BAR_HALO_RING_PX,
	};
}

/** A swipe up on the card puts Lumen back in the circle; anything shorter or sideways is a tap. */
const SWIPE_PX = 36;

export function swipeCollapses(dx: number, dy: number): boolean {
	return dy <= -SWIPE_PX && Math.abs(dy) > Math.abs(dx);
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
