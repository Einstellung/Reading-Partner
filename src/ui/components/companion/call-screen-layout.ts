// The live character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export function expandedHeadLayout(stage: "half" | "full", phone: boolean, keyboardCovered = 0) {
	const targetWidth = stage === "half" ? "58vw" : phone ? "65vw" : "40dvh, 360px, 72vw";
	// Keep room for captions and, on the phone, the grip and composer.
	const contentRoom = stage === "half" ? "13rem" : phone ? "12.25rem" : "8rem";
	const available = `calc(100dvh - max(env(safe-area-inset-bottom), ${keyboardCovered}px))`;
	const fitWidth = `max(0px, calc((${available} - var(--call-portrait-top) - ${NAME_ROOM} - ${contentRoom}) / ${PORTRAIT_HEIGHT_RATIO}))`;
	const portraitEnd = `calc(var(--call-portrait-top) + var(--call-portrait-height) + ${NAME_ROOM})`;
	return {
		"--call-portrait-top": PORTRAIT_TOP,
		"--call-portrait-width": `min(${targetWidth}, ${fitWidth})`,
		"--call-portrait-height": `calc(var(--call-portrait-width) * ${PORTRAIT_HEIGHT_RATIO})`,
		"--call-hero-height": stage === "half" ? `max(calc(${available} * 0.46), ${portraitEnd})` : portraitEnd,
	};
}
