import type { ViewportSize } from "../common/panel-position";
import type { PhoneStage } from "./lumen-stage";
import { PHONE_CIRCLE_ROOM_PX, PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "./phone-row";

// The wide character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export const PHONE_PORTRAIT_MOTION = "motion-safe:duration-[420ms] motion-safe:ease-[cubic-bezier(.28,.72,.28,1.03)]";

export const PHONE_ART_INSET_PX = 1;
const PHONE_ART_PX = PHONE_TOUCH_PX + 2 * PHONE_ART_INSET_PX;
// Painted width of the 512px artwork before the companion's live poses scale
// it. The vertical bounds leave room for the tuft and body as they move.
const PAINT_TOP = 0.055;
const PAINT_BOTTOM = 0.947;
const PAINT_HEIGHT = PAINT_BOTTOM - PAINT_TOP;
const PAINT_WIDTH = 0.625;
const PAINT_TOP_GAP = 12;
const PAINT_BOTTOM_GAP = 8;
const CIRCLE_CENTER = 73;
const MIN_ART_ASPECT = 0.70;

export function phoneCallLayout(stage: PhoneStage, viewport: ViewportSize) {
	const side = PHONE_TOUCH_PX;
	if (stage === "idle") {
		return { x: 1, y: 1, dy: 0, pillTop: PHONE_KEY_TOP_PX + side - 8, heroHeight: PHONE_ROW_PX };
	}

	const targetWidth = viewport.width * 0.79 / PAINT_WIDTH;
	const minHeroHeight = targetWidth * PAINT_HEIGHT * 0.76 + PAINT_TOP_GAP + PAINT_BOTTOM_GAP;
	const heroHeight = Math.max(
		Math.round(viewport.height * 0.45),
		Math.min(Math.ceil(minHeroHeight), Math.round(viewport.height * 0.48)),
	);
	const maxArtHeight = Math.max(0, heroHeight - PAINT_TOP_GAP - PAINT_BOTTOM_GAP) / PAINT_HEIGHT;
	const artWidth = Math.min(targetWidth, maxArtHeight / MIN_ART_ASPECT);
	const artHeight = Math.min(artWidth, maxArtHeight);
	const aspect = artWidth > 0 ? artHeight / artWidth : 1;

	if (stage === "circle") {
		const scale = 2.5;
		const y = scale * aspect;
		const artCenter = (PAINT_TOP + PAINT_BOTTOM) / 2 * PHONE_ART_PX - PHONE_ART_INSET_PX;
		const dy = CIRCLE_CENTER - PHONE_KEY_TOP_PX - artCenter * y;
		return { x: scale, y, dy, pillTop: PHONE_KEY_TOP_PX + side * scale - 10, heroHeight: PHONE_CIRCLE_ROOM_PX };
	}

	const x = artWidth / PHONE_ART_PX;
	const y = artHeight / PHONE_ART_PX;
	const dy = PAINT_TOP_GAP - PAINT_TOP * artHeight + PHONE_ART_INSET_PX * y - PHONE_KEY_TOP_PX;
	return { x, y, dy, pillTop: heroHeight - 33, heroHeight };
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
