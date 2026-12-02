// The passage's flight from the page into the lesson (DESIGN 「带进来要看得见」):
// a copy of the paragraph lifts off where it sat on the page and lands on the
// reader's "reading here" row (ReadingHereQuote, data-reading-here) while the
// conversation fades in over the book, about 400ms. With reduced motion the
// row and the conversation are simply there.
//
// The row is drawn a frame or two after the entry (the line is sent once the
// call is up), so the copy waits on the page for it and flies once it exists.

import { t } from '../../../../i18n';
import { passageOpening } from '../../../../reading/session/reading-here';
import { cn } from '../../lib/utils';
import { OVERLAY_Z } from '../../ui/overlay';

export interface FlightRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

export const FLIGHT_MS = 400;
// How long the copy waits for its row before it gives up and fades where it is.
const WAIT_FRAMES = 90;

export function prefersReducedMotion(): boolean {
	try {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	} catch {
		return false;
	}
}

/** The copy's path: from the page's box to the row's, growing no taller than the row. */
export function flightKeyframes(from: FlightRect, to: FlightRect): Keyframe[] {
	const px = (n: number) => `${Math.round(n)}px`;
	const startHeight = Math.min(from.height, Math.max(to.height * 2, 80));
	return [
		{ left: px(from.left), top: px(from.top), width: px(from.width), height: px(startHeight), opacity: 1, offset: 0 },
		{ left: px(to.left), top: px(to.top), width: px(to.width), height: px(to.height), opacity: 1, offset: 1 },
	];
}

function copyOf(text: string, at: FlightRect): HTMLDivElement {
	const el = document.createElement('div');
	el.setAttribute('aria-hidden', 'true');
	el.dataset.passageFlight = '';
	const head = document.createElement('span');
	head.textContent = t('chat.lesson.readingHere');
	head.className = 'mb-1 block text-[11px] font-medium uppercase tracking-wide text-accent-line';
	const body = document.createElement('span');
	body.textContent = passageOpening(text);
	body.className = 'block border-l-[3px] border-accent-line pl-3 font-display italic text-neutral-700 leading-[1.6]';
	el.append(head, body);
	// A hand-placed floater over the book and the conversation fading in.
	el.className = cn(
		'pointer-events-none fixed box-border overflow-hidden rounded-2xl bg-[var(--color-muted-soft)] px-4 py-3 text-[15px] shadow-[0_8px_30px_rgba(0,0,0,0.16)]',
		OVERLAY_Z.floating,
	);
	Object.assign(el.style, {
		left: `${at.left}px`,
		top: `${at.top}px`,
		width: `${at.width}px`,
		height: `${Math.min(at.height, 160)}px`,
	});
	return el;
}

function rectOf(el: Element): FlightRect {
	const r = el.getBoundingClientRect();
	return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/**
 * Fly the passage from `from` to the row keyed `key`. `stage` is the
 * conversation's box, faded in under the flight.
 */
export function flyPassage(opts: {
	from: FlightRect;
	text: string;
	key: string;
	stage?: () => Element | null;
}): void {
	if (prefersReducedMotion() || typeof document === 'undefined') return;
	const stage = opts.stage?.();
	stage?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FLIGHT_MS, easing: 'ease-out' });
	const copy = copyOf(opts.text, opts.from);
	document.body.append(copy);
	let frames = 0;
	const seek = () => {
		const target = document.querySelector<HTMLElement>(`[data-reading-here="${CSS.escape(opts.key)}"]`);
		if (!target) {
			if (++frames < WAIT_FRAMES) {
				requestAnimationFrame(seek);
				return;
			}
			copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = () => copy.remove();
			return;
		}
		// The row stands in for the copy from the moment it lands; until then
		// there is one passage on screen, not two.
		target.style.visibility = 'hidden';
		const flight = copy.animate(flightKeyframes(rectOf(copy), rectOf(target)), {
			duration: FLIGHT_MS,
			easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
			fill: 'forwards',
		});
		const land = () => {
			target.style.visibility = '';
			copy.remove();
		};
		flight.onfinish = land;
		flight.oncancel = land;
	};
	requestAnimationFrame(seek);
}
