// Tool and UI icons, all drawn for this project as stroke-based glyphs on
// currentColor.

// Normalized stroke weights (7.5% of viewBox) so 16px/20px/24px glyphs share
// consistent visual line thickness.
export const ICON_STROKE_16 = 1.2;
export const ICON_STROKE_20 = 1.5;
export const ICON_STROKE_24 = 1.8;

interface IconProps {
	size?: number;
}

function svgProps(size: number) {
	return {
		width: size,
		height: size,
		viewBox: '0 0 20 20',
		fill: 'none',
		xmlns: 'http://www.w3.org/2000/svg',
	};
}

// Open-hand browse cursor (the classic PDF-viewer hand).
export function IconPointer({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_24}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M18 11V6a2 2 0 0 0-4 0v5" />
			<path d="M14 10V4a2 2 0 0 0-4 0v2" />
			<path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
			<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
		</svg>
	);
}

// Chisel-tip marker over the line it just highlighted.
export function IconHighlight({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M12.6 3.4L16.6 7.4L9.9 14.1L4.9 15.1L5.9 10.1L12.6 3.4Z" />
			<path d="M4 17.8H16" strokeWidth="1.8" />
		</svg>
	);
}

// Text underline: a "U" over its line.
export function IconUnderline({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
		>
			<path d="M6.2 3.6V9.2C6.2 11.3 7.9 13 10 13C12.1 13 13.8 11.3 13.8 9.2V3.6" />
			<path d="M5 16.6H15" />
		</svg>
	);
}

// Dashed marquee rectangle for the area/image capture tool.
export function IconArea({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
		>
			<rect x="3.2" y="3.2" width="13.6" height="13.6" rx="1.6" strokeDasharray="2.9 2.3" />
		</svg>
	);
}

// An audio waveform: five rounded vertical bars. Voice chat with the companion.
export function IconWave({ size = 22 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.4"
			strokeLinecap="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M4 10v4M8 6v12M12 8.5v7M16 4v16M20 10v4" />
		</svg>
	);
}

// A heavy X: ending a voice chat.
export function IconEnd({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.6"
			strokeLinecap="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M6 6l12 12M18 6L6 18" />
		</svg>
	);
}

// Plain X.
export function IconClose({ size = 16 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_16}
			strokeLinecap="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M4.5 4.5L11.5 11.5" />
			<path d="M11.5 4.5L4.5 11.5" />
		</svg>
	);
}

// Sparkle for the AI-thread marker.
export function IconSparkle({ size = 20 }: IconProps) {
	return (
		<svg {...svgProps(size)}>
			<path
				d="M10 2.5L11.4 7.1C11.6 7.7 12.1 8.2 12.7 8.4L17.3 9.8L12.7 11.2C12.1 11.4 11.6 11.9 11.4 12.5L10 17.1L8.6 12.5C8.4 11.9 7.9 11.4 7.3 11.2L2.7 9.8L7.3 8.4C7.9 8.2 8.4 7.7 8.6 7.1L10 2.5Z"
				fill="currentColor"
			/>
			<path d="M15.75 2.5L16.3 4.2L18 4.75L16.3 5.3L15.75 7L15.2 5.3L13.5 4.75L15.2 4.2L15.75 2.5Z" fill="currentColor" />
		</svg>
	);
}

// Speech bubble with a tail pointing down at the marked line, over a heavier
// underline: the AI pen, which asks about the one passage it just marked.
export function IconAskHere({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="3.4" y="2.8" width="13.2" height="8.8" rx="2.6" />
			<path d="M7.6 11.6L8.3 14.7L11 11.6" />
			<path d="M4.6 17.6H15.4" strokeWidth="1.9" />
		</svg>
	);
}

// Memory-chip glyph for the AI observations tab.
export function IconObservations({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="5" y="5" width="10" height="10" rx="1.5" />
			<rect x="8" y="8" width="4" height="4" />
			<path d="M7.5 5V2.75" />
			<path d="M12.5 5V2.75" />
			<path d="M7.5 17.25V15" />
			<path d="M12.5 17.25V15" />
			<path d="M5 7.5H2.75" />
			<path d="M5 12.5H2.75" />
			<path d="M17.25 7.5H15" />
			<path d="M17.25 12.5H15" />
		</svg>
	);
}

// Send arrow for the chat composer.
export function IconSend({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M8 13V3M8 3L4 7M8 3L12 7" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

// The same up arrow on the desktop's Update pill.
export const IconArrowUp = IconSend;

// Down arrow for a transcript's jump to its newest message: the send arrow turned.
export function IconArrowDown({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M8 3V13M8 13L4 9M8 13L12 9" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

// Right arrow after a call to action that goes somewhere (Today's Continue reading).
export function IconArrowRight({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M3 8H13M13 8L9 4M13 8L9 12" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

// Microphone glyph for push-to-talk voice input.
export function IconMic({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="6" y="1.75" width="4" height="7.5" rx="2" fill="currentColor" />
			<path
				d="M3.75 7.25V8C3.75 10.35 5.65 12.25 8 12.25C10.35 12.25 12.25 10.35 12.25 8V7.25"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
			/>
			<path d="M8 12.5V14.25M6 14.25H10" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" />
		</svg>
	);
}

// Keyboard, for switching a composer back out of voice mode.
export function IconKeyboard({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="1.25" y="3.75" width="13.5" height="8.5" rx="1.75" stroke="currentColor" strokeWidth={ICON_STROKE_16} />
			<path
				d="M4 6.25h.01M6.5 6.25h.01M9 6.25h.01M11.5 6.25h.01M4 8.5h.01M6.5 8.5h.01M9 8.5h.01M11.5 8.5h.01M5.25 10.5h5.5"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
			/>
		</svg>
	);
}

// Filled square to stop a streaming reply.
export function IconStop({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" />
		</svg>
	);
}

// Copy glyph (two sheets) for the message copy action.
export function IconCopy({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="5.75" y="5.75" width="7.5" height="7.5" rx="1.75" stroke="currentColor" strokeWidth={ICON_STROKE_16} />
			<path
				d="M10.25 3.75C10.25 3.06 9.69 2.5 9 2.5H4.25C3.28 2.5 2.5 3.28 2.5 4.25V9C2.5 9.69 3.06 10.25 3.75 10.25"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
			/>
		</svg>
	);
}

// Check mark for the "copied" confirmation.
export function IconCheck({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

// Expand/maximize glyph for the call bubble.
export function IconExpand({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M6 2.5H2.5V6M10 2.5H13.5V6M13.5 10V13.5H10M6 13.5H2.5V10"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// The expand glyph turned inwards: back to the smaller size.
export function IconShrink({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M2.5 6H6V2.5M13.5 6H10V2.5M10 13.5V10H13.5M2.5 10H6V13.5"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// Two arrows out to the corners: the phone call's circle opens into its card.
export function IconExpandDiagonal({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M9.25 6.75L13 3M9.75 3H13V6.25M6.75 9.25L3 13M3 9.75V13H6.25"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// The same arrows pointing in: the card back to the circle.
export function IconCollapseDiagonal({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M13 3L9.25 6.75M9.25 3.75V6.75H12.25M3 13L6.75 9.25M3.75 9.25H6.75V12.25"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// Panel glyph for the sidebar collapse/expand toggle.
export function IconSidebar({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinejoin="round"
		>
			<rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.5" />
			<path d="M8 3.75V16.25" />
		</svg>
	);
}

// Table-of-contents glyph for the outline tab.
export function IconOutline({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
		>
			<path d="M3.5 5H16.5" />
			<path d="M6.75 8.75H16.5" />
			<path d="M6.75 12.25H16.5" />
			<path d="M3.5 16H16.5" />
		</svg>
	);
}

// Two letters at two sizes: the display settings the phone's reader opens from
// its bar (type size, leading, margins, paper).
export function IconTextSize({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M1.75 15.25L5.5 4.75L9.25 15.25" />
			<path d="M3.1 11.5H7.9" />
			<path d="M12 15.25L14.5 8.25L17 15.25" />
			<path d="M12.9 12.75H16.1" />
		</svg>
	);
}

// Paged reading layout: a page framed by left/right flip chevrons.
export function IconPagedLayout({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="7" y="4" width="6" height="12" rx="1" />
			<path d="M4 7L2.5 10L4 13" />
			<path d="M16 7L17.5 10L16 13" />
		</svg>
	);
}

// Down chevron for the toolbar "More" overflow menu.
export function IconChevronDown({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M5.5 8L10 12.5L14.5 8" />
		</svg>
	);
}

// Up chevron for a select list that has more above the visible rows.
export function IconChevronUp({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M5.5 12.5L10 8L14.5 12.5" />
		</svg>
	);
}

// Gear for the settings entry: six broad teeth round an open hub. Eight thin
// spokes read as a sun at 18px, so the teeth are few and wide enough to stay
// teeth at that size.
export function IconGear({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M8.16 3.98L8.52 1.63L11.48 1.63L11.84 3.98A6.3 6.3 0 0 1 14.3 5.39L16.51 4.54L17.99 7.09L16.14 8.58A6.3 6.3 0 0 1 16.14 11.42L17.99 12.91L16.51 15.46L14.3 14.61A6.3 6.3 0 0 1 11.84 16.02L11.48 18.37L8.52 18.37L8.16 16.02A6.3 6.3 0 0 1 5.7 14.61L3.49 15.46L2.01 12.91L3.86 11.42A6.3 6.3 0 0 1 3.86 8.58L2.01 7.09L3.49 4.54L5.7 5.39A6.3 6.3 0 0 1 8.16 3.98Z" />
			<circle cx="10" cy="10" r="2.5" />
		</svg>
	);
}

// Magnifier with a plus, for zoom-in in the overflow menu.
export function IconZoomIn({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<circle cx="8.5" cy="8.5" r="5" />
			<path d="M12.2 12.2L16.5 16.5" />
			<path d="M8.5 6.5V10.5M6.5 8.5H10.5" />
		</svg>
	);
}

// Magnifier with a minus, for zoom-out in the overflow menu.
export function IconZoomOut({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<circle cx="8.5" cy="8.5" r="5" />
			<path d="M12.2 12.2L16.5 16.5" />
			<path d="M6.5 8.5H10.5" />
		</svg>
	);
}

// Page with side arrows: fit-to-width.
export function IconFitWidth({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="6" y="3.5" width="8" height="13" rx="1" />
			<path d="M4 10H1.75M3 8.5L1.5 10L3 11.5" />
			<path d="M16 10H18.25M17 8.5L18.5 10L17 11.5" />
		</svg>
	);
}

// A tray with an arrow going into it: file this into my reading context
// (docs/21). Deliberately not a heart or a bookmark — this is not a favourites
// list, and the glyph should not read like one.
export function IconFileInto({ size = 16 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_16}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M8 2V8.6M5.6 6.4L8 8.8L10.4 6.4" />
			<path d="M2.5 10.4H5.6L6.4 11.9H9.6L10.4 10.4H13.5V12.4C13.5 13 13 13.5 12.4 13.5H3.6C3 13.5 2.5 13 2.5 12.4V10.4Z" />
		</svg>
	);
}

// Trash can for the delete action.
export function IconTrash({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M6 2.5H10M2.5 4.5H13.5M12 4.5L11.5 13C11.45 13.55 11 14 10.45 14H5.55C5 14 4.55 13.55 4.5 13L4 4.5M6.5 7V11.5M9.5 7V11.5"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// A folder with an arrow going in: moving a file to another topic.
export function IconMoveTo({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path
				d="M2 4.5C2 3.95 2.45 3.5 3 3.5H6L7.5 5H13C13.55 5 14 5.45 14 6V12C14 12.55 13.55 13 13 13H3C2.45 13 2 12.55 2 12V4.5Z"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinejoin="round"
			/>
			<path
				d="M5.5 9H10.5M8.75 7.25L10.5 9L8.75 10.75"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// Two books standing on a shelf: the Materials section of a topic, which is the
// shelf itself.
export function IconBooks({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M3.25 4.25H7.25V16.25H3.25V4.25Z" />
			<path d="M9.25 4.25H13.25V16.25H9.25V4.25Z" />
			<path d="M15 5L17.25 15.75" />
		</svg>
	);
}

// The reader's book-level AI entry (docs/09): an open book with a sparkle set
// into a gap in its top-right edge — the book itself, and the AI that reads it
// with you. That is what the button opens, and it is the one thing in the tray
// that is not a tool.
//
// The book is drawn in the house system (currentColor, 1.5 stroke, round caps)
// so it sits with IconSidebar and IconGear in the same bar. Only the sparkle
// takes a colour, and it takes the one token allowed to carry the green:
// --accent-line, through the `stroke-accent-line` utility rather than a hex, so
// it follows the palette (docs/52 — the green draws marks and lines, never an
// area of fill), which is also why the sparkle is stroked hollow.
//
// Every coordinate is traced from the reference drawing rather than estimated:
// its strokes were binarised, reduced to centrelines, and mapped into this
// 24-unit box at 0.01965 units per reference pixel, centred on its own ink so
// the mark stands as tall as the tool icons it sits beside. That is where the
// page edges come from — each one runs nearly level out of its outer corner and
// only falls in the half nearest the spine, where the two pages close into a
// point the spine runs down into.
//
// The two pages are not mirrored. The left one is closed on all four sides; the
// right one is open at the top, where its top edge stops short and its outer
// edge starts below where that edge would have landed. The sparkle sits in that
// gap, so it reads as part of the drawing rather than a badge parked beside it.
//
// The reference draws at half our stroke weight, so tracing it exactly puts the
// sparkle's ink against the book's. The two loose ends around it give way, not
// the sparkle: the broken top edge is pulled back 0.34 along its own curve and
// the outer edge's top end 1.2 down, which leaves 0.4 units of clear ground
// between the two drawings.
//
// Judge it at 20px, the size it is drawn at in the bar. Blown up, an open book
// reads a little like a lowercase m — every open-book glyph does, and that is
// not a defect to draw out. What 20px needs is that the two pages stay open: a
// white cavity in each, with the spine a dark line down the middle.
//
// The sparkle is stroked at 1.2, not the book's 1.5: at 1.5 its cavity closes
// at 20px and it reads as a green blob rather than a star.
export function IconBookSparkle({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M11.51 9.5C9.28 6.66 4.57 6.61 3.35 6.9C3.1 6.96 2.03 7.02 2.03 8.03V17.96C2.03 18.62 2.2 19.07 2.99 18.96C7.24 18.37 8.84 19.51 11.51 20.62Z" />
			<path d="M11.51 9.5C12.44 8.72 13.62 7.48 16.31 7" />
			<path d="M21.28 9.17V17.91C21.28 18.64 21.01 18.97 20.33 18.91C17.07 18.62 15.35 18.74 11.51 20.62" />
			<path
				d="M19.8 3.23Q20.16 5.45 22.12 5.73Q20.16 6 19.8 8.23Q19.44 6 17.48 5.73Q19.44 5.45 19.8 3.23Z"
				strokeWidth="1.2"
				className="stroke-accent-line"
			/>
		</svg>
	);
}

// A screen on a stand: a retell being prepared.
export function IconRetell({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M3.25 3.75H16.75V12.25H3.25V3.75Z" />
			<path d="M10 12.25V15.25" />
			<path d="M7 17.25L10 15.25L13 17.25" />
		</svg>
	);
}

// The same screen, with someone talking at it: a talk being given out loud.
// Deliberately IconRetell's frame — a rehearsal is that retell, one step on — with
// the stand replaced by a microphone, which is the only thing this section adds.
export function IconRehearse({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M3.25 3.75H16.75V11.25H3.25V3.75Z" />
			<rect x="8.5" y="12.75" width="3" height="4.5" rx="1.5" />
			<path d="M6.75 15.5C6.75 17.2 8.2 18.5 10 18.5C11.8 18.5 13.25 17.2 13.25 15.5" />
		</svg>
	);
}

// The shell sidebar's Today: a house. The day starts at home.
export function IconToday({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M3 8.5L10 3L17 8.5V16C17 16.55 16.55 17 16 17H4C3.45 17 3 16.55 3 16V8.5Z" />
			<path d="M8 17V11.5H12V17" />
		</svg>
	);
}

// Left chevron for back navigation across mobile and article chrome.
export function IconChevronLeft({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M12.5 4.5L7 10L12.5 15.5" />
		</svg>
	);
}

// The mark on a card that is itself a button: the whole card opens, and this is
// where it says so.
export function IconChevronRight({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M7.5 4.5L13 10L7.5 15.5" />
		</svg>
	);
}

// Cloud with a downward arrow: a book synced in the cloud and ready to download.
export function IconCloudDownload({ size = 16 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_16}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M4.6 11.2H3.8A2.3 2.3 0 0 1 3.55 6.62 3.6 3.6 0 0 1 10.5 5.45a2.6 2.6 0 0 1 1.7 4.72" />
			<path d="M8 8.2V13.4M6.1 11.6L8 13.5L9.9 11.6" />
		</svg>
	);
}

// Handing the open file to another app (docs/70: the phone lesson's "Open in…").
// A page with an arrow leaving it, which is the gesture the system panel makes.
export function IconShareOut({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M10 2.6V11" />
			<path d="M7.2 5.4L10 2.6L12.8 5.4" />
			<path d="M5.5 8.2H4.2C3.54 8.2 3 8.74 3 9.4V16.2C3 16.86 3.54 17.4 4.2 17.4H15.8C16.46 17.4 17 16.86 17 16.2V9.4C17 8.74 16.46 8.2 15.8 8.2H14.5" />
		</svg>
	);
}

// The two ends of the Display sheet's line-spacing track (docs/70): the same
// block of text set close together and set apart.
export function IconLinesTight({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
		>
			<path d="M3.5 6.25H16.5" />
			<path d="M3.5 8.75H16.5" />
			<path d="M3.5 11.25H16.5" />
			<path d="M3.5 13.75H12.5" />
		</svg>
	);
}

export function IconLinesLoose({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
		>
			<path d="M3.5 4H16.5" />
			<path d="M3.5 10H16.5" />
			<path d="M3.5 16H12.5" />
		</svg>
	);
}

// The two ends of the Display sheet's margins track: a page whose lines run
// close to its edges, and one whose lines keep well clear of them.
export function IconMarginsNarrow({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="3.25" y="2.75" width="13.5" height="14.5" rx="1.5" />
			<path d="M5.75 6.5H14.25" />
			<path d="M5.75 10H14.25" />
			<path d="M5.75 13.5H11.75" />
		</svg>
	);
}

export function IconMarginsWide({ size = 20 }: IconProps) {
	return (
		<svg
			{...svgProps(size)}
			stroke="currentColor"
			strokeWidth={ICON_STROKE_20}
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect x="3.25" y="2.75" width="13.5" height="14.5" rx="1.5" />
			<path d="M8 6.5H12" />
			<path d="M8 10H12" />
			<path d="M8 13.5H10.5" />
		</svg>
	);
}

// A handset: the call key at the top right (LumenTop).
export function IconPhone({ size = 18 }: IconProps) {
	return (
		<svg {...svgProps(size)}>
			<path
				d="M6.2 3.2 4.6 3.6c-.8.2-1.3 1-1.1 1.8 1.2 5.4 5.5 9.7 10.9 10.9.8.2 1.6-.3 1.8-1.1l.4-1.6c.2-.6-.1-1.2-.7-1.5l-2-.9c-.5-.2-1.1-.1-1.4.3l-.8 1c-1.9-.9-3.4-2.4-4.3-4.3l1-.8c.4-.3.5-.9.3-1.4l-.9-2c-.3-.6-.9-.9-1.5-.7Z"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_20}
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// The microphone struck through: muted (LumenTop's call pill).
export function IconMicOff({ size = 16 }: IconProps) {
	return (
		<svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="6" y="1.75" width="4" height="7.5" rx="2" fill="currentColor" />
			<path
				d="M3.75 7.25V8C3.75 10.35 5.65 12.25 8 12.25C10.35 12.25 12.25 10.35 12.25 8V7.25"
				stroke="currentColor"
				strokeWidth={ICON_STROKE_16}
				strokeLinecap="round"
			/>
			<path d="M8 12.5V14.25M6 14.25H10M2.5 2.5L13.5 13.5" stroke="currentColor" strokeWidth={ICON_STROKE_16} strokeLinecap="round" />
		</svg>
	);
}

// A thin plus: the glyph on a soft capsule that adds something.
export function IconPlus({ size = 16 }: IconProps) {
	return (
		<svg {...svgProps(size)}>
			<path d="M10 4.5v11M4.5 10h11" stroke="currentColor" strokeWidth={ICON_STROKE_20} strokeLinecap="round" />
		</svg>
	);
}

// Horizontal sliders for Settings > Features.
export function IconSliders({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_24}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<line x1="21" x2="14" y1="4" y2="4" />
			<line x1="10" x2="3" y1="4" y2="4" />
			<line x1="21" x2="12" y1="12" y2="12" />
			<line x1="8" x2="3" y1="12" y2="12" />
			<line x1="21" x2="16" y1="20" y2="20" />
			<line x1="12" x2="3" y1="20" y2="20" />
			<line x1="14" x2="14" y1="2" y2="6" />
			<line x1="8" x2="8" y1="10" y2="14" />
			<line x1="16" x2="16" y1="18" y2="22" />
		</svg>
	);
}

// Minimal extension plug for Settings > Optional.
export function IconPlug({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_24}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M12 22v-5" />
			<path d="M9 8V2" />
			<path d="M15 8V2" />
			<path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
		</svg>
	);
}

// Lab flask for Settings > Experiments.
export function IconFlask({ size = 20 }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={ICON_STROKE_24}
			strokeLinecap="round"
			strokeLinejoin="round"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2" />
			<path d="M8.5 2h7" />
			<path d="M7 16h10" />
		</svg>
	);
}
