// Lumen on Today's hero, drawn into the hero's two slots (home-lumen.ts): his
// head peeking out from behind the cover, and the newest box card's question in
// a speech bubble beside him. A tap on either is the tap on him at the top: his
// conversation at the door, with the box's cards in it.
//
// He stays mounted while a call or his conversation puts him back at the top,
// faded out, so the two hand over in one crossfade instead of a jump.
//
// Rendering and event binding only.

import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import type { HomeLumenSlots } from "./home-lumen";

// Out and back in at the same pace as the top's own fade (LumenTop.tsx).
const FADE = "motion-safe:transition-[opacity,visibility] motion-safe:duration-300";
const AWAY = "invisible opacity-0";

export function HomeLumen({
	slots,
	shown,
	phone,
	avatar,
	line,
	onTap,
	figureStyle,
}: {
	slots: HomeLumenSlots;
	shown: boolean;
	phone: boolean;
	avatar: ReactNode;
	line: string | null;
	onTap: () => void;
	figureStyle: CSSProperties;
}) {
	return (
		<>
			{createPortal(
				<div className={cn("h-full w-full", FADE, !shown && AWAY)} style={figureStyle}>
					{avatar}
				</div>,
				slots.lumen,
			)}
			{line !== null &&
				createPortal(
					<button
						type="button"
						data-lumen="bubble"
						aria-haspopup="dialog"
						onClick={onTap}
						className={cn(
							"relative block w-fit max-w-full cursor-pointer rounded-[20px] bg-card px-4 py-3 text-left text-foreground",
							"shadow-[0_12px_32px_-14px_rgb(37_41_34/0.26),0_1px_3px_rgb(37_41_34/0.06)]",
							"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
							phone ? "text-[15px] leading-[1.45]" : "text-[16px] leading-[1.45]",
							FADE,
							!shown && AWAY,
						)}
					>
						{/* The tail, on the side he is on, low, pointing at him. */}
						<span
							aria-hidden="true"
							className={cn("absolute -left-[5px] size-3 rotate-45 rounded-[2px] bg-card", phone ? "top-[58%]" : "bottom-[14px]")}
						/>
						<span className="relative line-clamp-4">{line}</span>
					</button>,
					slots.bubble,
				)}
		</>
	);
}
