import type { ViewportSize } from "../common/panel-position";
import type { PhoneStage } from "./lumen-stage";
import { PHONE_CIRCLE_ROOM_PX, PHONE_KEY_TOP_PX, PHONE_ROW_PX, PHONE_TOUCH_PX } from "./phone-row";

// The wide character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export const PHONE_PORTRAIT_MOTION = "motion-safe:duration-[420ms] motion-safe:ease-[cubic-bezier(.28,.72,.28,1.03)]";

export function phoneCallLayout(stage: PhoneStage, viewport: ViewportSize) {
	const side = PHONE_TOUCH_PX;
	if (stage === "idle") {
		return { x: 1, y: 1, dy: 0, pillTop: PHONE_KEY_TOP_PX + side - 8, heroHeight: PHONE_ROW_PX };
	}
	if (stage === "circle") {
		const scale = 2.5;
		const pillTop = PHONE_KEY_TOP_PX + side * scale - 10;
		return { x: scale, y: scale, dy: 0, pillTop, heroHeight: PHONE_CIRCLE_ROOM_PX };
	}
	const heroHeight = Math.round(viewport.height * 0.45);
	// The painting is transparent around the body. Enlarge the square art
	// through that margin and crop the lower body below the face.
	const width = Math.min(viewport.width * 1.52, heroHeight * 1.85);
	const height = Math.min(width / 1.08, heroHeight * 1.34);
	const dy = heroHeight * 0.06 - height * 0.085 - PHONE_KEY_TOP_PX;
	return { x: width / side, y: height / side, dy, pillTop: heroHeight - 33, heroHeight };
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
