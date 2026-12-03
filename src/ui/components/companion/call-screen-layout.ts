// The live character, including its tallest pose, fits a 2:3 portrait frame.
// The room below the frame includes the name pill and a gap before the transcript.
const PORTRAIT_TOP = "max(1rem, calc(env(safe-area-inset-top) + 0.5rem))";
const PORTRAIT_HEIGHT_RATIO = 1.5;
const NAME_ROOM = "2.75rem";

export function phoneCallLayout(keyboardCovered = 0) {
	const heroHeight = `calc((100dvh - max(env(safe-area-inset-bottom), ${keyboardCovered}px)) / 2)`;
	const fitWidth = `max(0px, calc((var(--call-hero-height) - var(--call-portrait-top) - ${NAME_ROOM}) / ${PORTRAIT_HEIGHT_RATIO}))`;
	return {
		"--call-portrait-top": PORTRAIT_TOP,
		"--call-portrait-width": `min(58vw, ${fitWidth})`,
		"--call-portrait-height": `calc(var(--call-portrait-width) * ${PORTRAIT_HEIGHT_RATIO})`,
		"--call-hero-height": heroHeight,
	};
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
