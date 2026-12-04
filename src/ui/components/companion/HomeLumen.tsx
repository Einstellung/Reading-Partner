// Lumen on Today's hero, drawn into the hero's two slots (home-lumen.ts): his
// head peeking out from behind the cover, and the newest box card's question in
// a speech bubble beside him. A tap on either is the tap on him at the top: his
// conversation at the door, with the box's cards in it.
//
// He stays mounted while a call or his conversation puts him back at the top,
// faded out, so the two hand over in one crossfade instead of a jump.
//
// Rendering and event binding only.

import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";
import type { HomeLumenSlots } from "./home-lumen";

// Out and back in at the same pace as the top's own fade (LumenTop.tsx).
const FADE = "motion-safe:transition-[opacity,visibility] motion-safe:duration-300";
const AWAY = "pointer-events-none invisible opacity-0";

export function HomeLumen({
	slots,
	shown,
	phone,
	avatar,
	line,
	onTap,
}: {
	slots: HomeLumenSlots;
	shown: boolean;
	phone: boolean;
	avatar: ReactNode;
	line: string | null;
	onTap: () => void;
}) {
	return (
		<>
			{createPortal(
				<div
					aria-hidden={!shown || undefined}
					className={cn(
						// The pool and halo are the first two layers of the companion drawing.
						"h-full w-full [&_[data-companion]>span:nth-child(-n+2)]:opacity-5",
						FADE,
						!shown && AWAY,
					)}
				>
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
						aria-hidden={!shown || undefined}
						tabIndex={shown ? undefined : -1}
						onClick={onTap}
						className={cn(
							"relative block min-h-11 w-fit max-w-full cursor-pointer rounded-[20px] bg-card px-4 py-3 text-left text-foreground",
							"shadow-[0_16px_32px_-14px_rgb(37_41_34/0.2),0_1px_3px_rgb(37_41_34/0.05)]",
							"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
							phone ? "px-3.5 text-[14px]/[1.4]" : "text-[16px]/[1.4]",
							FADE,
							!shown && AWAY,
						)}
					>
						{/* The tail sits on his side of the bubble, below the first line. */}
						<span
							aria-hidden="true"
							className={cn("pointer-events-none absolute -left-[5px] size-3 rotate-45 rounded-[2px] bg-card", phone ? "top-[58%]" : "bottom-[14px]")}
						/>
						<span className="relative line-clamp-4">{line}</span>
					</button>,
					slots.bubble,
				)}
		</>
	);
}
