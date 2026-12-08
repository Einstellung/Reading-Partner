// Lumen on Today's hero, drawn into the hero's two slots (home-lumen.ts): his
// head peeking out from behind the cover, with a book question or a box card
// beside him. The bubble and the head open the same conversation.
//
// He stays mounted while a call or his conversation puts him back at the top,
// faded out, so the two hand over in one crossfade instead of a jump.
//
// Rendering and event binding only.

import { cloneElement, useEffect, useRef, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import { CoverText } from "../markdown/CoverText";
import type { CompanionProps } from "./Companion";
import type { HomeLumenSlots } from "./home-lumen";

// Out and back in at the same pace as the top's own fade (LumenTop.tsx).
const FADE = "motion-safe:transition-[opacity,visibility] motion-safe:duration-300";
const AWAY = "pointer-events-none invisible opacity-0";
const PEEK = [
	"[&_[data-companion]]:origin-bottom-left [&_[data-companion]]:[transform:rotate(14deg)]",
	"motion-safe:[&_[data-companion]]:[transition:transform_700ms_var(--home-hero-spring)]",
	"motion-safe:can-hover:group-hover/hero-book:[&_[data-companion]]:[transform:rotate(4deg)_translateX(10px)]",
	"[&_[data-companion]>span:first-child]:opacity-5 [&_[data-companion]>span:nth-child(2)]:opacity-5",
	"motion-safe:[&_[data-companion]>span:nth-child(2)]:[transition:opacity_280ms_ease]",
	"motion-safe:can-hover:group-hover/hero-book:[&_[data-companion]>span:nth-child(2)]:opacity-[0.38]",
];
// The blink is one short animation started every few seconds, not an endless
// one: the lid reads a custom property, and animating that restyles and lays
// out his whole drawing on every frame, which kept the main thread busy at
// rest and made the page stutter. Between blinks nothing on him animates
// except the breathing on hover, which is a transform.
const BLINK_EVERY_MS = 5_500;
const BLINK_MS = 240;
const PEEK_LOOPS = [
	"[&_[data-companion]]:[--companion-eye:var(--home-lumen-eye)]",
	"motion-safe:[&[data-blink]_[data-companion]]:animate-[home-lumen-blink_240ms_ease-in-out]",
	"motion-safe:can-hover:group-hover/hero-book:[&_[data-companion]]:animate-[home-lumen-breathe_2.6s_cubic-bezier(0.32,0.72,0,1)_infinite]",
	"motion-safe:can-hover:group-hover/hero-book:[&[data-blink]_[data-companion]]:animate-[home-lumen-blink_240ms_ease-in-out,home-lumen-breathe_2.6s_cubic-bezier(0.32,0.72,0,1)_infinite]",
];

export function HomeLumen({
	slots,
	shown,
	phone,
	avatar,
	line,
	doubt,
	onTap,
}: {
	slots: HomeLumenSlots;
	shown: boolean;
	phone: boolean;
	avatar: ReactElement<CompanionProps>;
	line: string | null;
	doubt: boolean;
	onTap: () => void;
}) {
	// While he is away (in a call's circle) the bubble keeps its last line, faded
	// out, so the hero's layout, which follows whether a bubble is there, holds
	// still when the call delivers the box card and the line goes.
	const lastLine = useRef(line);
	if (line !== null) lastLine.current = line;
	const bubbleLine = line ?? (shown ? null : lastLine.current);
	const peekRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = peekRef.current;
		if (!shown || !el) return;
		let open: ReturnType<typeof setTimeout> | undefined;
		const every = setInterval(() => {
			el.dataset.blink = "";
			open = setTimeout(() => delete el.dataset.blink, BLINK_MS);
		}, BLINK_EVERY_MS);
		return () => {
			clearInterval(every);
			clearTimeout(open);
			delete el.dataset.blink;
		};
	}, [shown]);
	return (
		<>
			{createPortal(
				<div
					ref={peekRef}
					aria-hidden={!shown || undefined}
					className={cn(
						"h-full w-full",
						PEEK,
						shown && PEEK_LOOPS,
						FADE,
						!shown && AWAY,
					)}
				>
					{/* The hero drives the existing drawing's lid and body at its own tempo. */}
					{cloneElement(avatar, { still: true })}
				</div>,
				slots.lumen,
			)}
			{bubbleLine !== null &&
				createPortal(
					// Entrance and float compose with the button's own hover transition.
					<div className="motion-safe:animate-[home-lumen-say-in_900ms_var(--home-hero-spring)_500ms_both,home-lumen-say-float_5s_ease-in-out_1.4s_infinite]">
						<button
							type="button"
							data-lumen="bubble"
							aria-haspopup={doubt ? undefined : "dialog"}
							aria-hidden={!shown || undefined}
							tabIndex={shown ? undefined : -1}
							onClick={onTap}
							className={cn(
								"relative block min-h-11 w-fit max-w-full cursor-pointer bg-card px-4 py-3 text-left text-foreground",
								"shadow-[0_1px_3px_rgb(37_41_34/0.04),0_16px_44px_rgb(37_41_34/0.09)]",
								"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
								phone ? "rounded-[18px] px-3.5 text-[14px]/[1.4]" : "rounded-[22px] text-[16px]/[1.4]",
								"motion-safe:[transition:opacity_300ms_ease,visibility_300ms_ease,transform_300ms_var(--home-hero-spring)]",
								"motion-safe:can-hover:hover:[transform:translateY(-2px)_scale(1.01)]",
								!shown && AWAY,
							)}
						>
							{/* The tail sits on his side of the bubble, below the first line. */}
							<span
								aria-hidden="true"
								className={cn("pointer-events-none absolute -left-[7px] size-4 rotate-45 rounded-[3px] bg-card", phone ? "top-[58%]" : "bottom-4")}
							/>
							<span className="relative line-clamp-4"><CoverText text={bubbleLine} /></span>
						</button>
					</div>,
					slots.bubble,
				)}
		</>
	);
}
