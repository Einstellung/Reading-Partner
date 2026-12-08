// A box item in the companion's conversation (docs/68, 2026-10-15): a card the program
// put there, drawn as a card and not as something the companion said. One cover line
// over where it came from. The pinned intake and a same-book lesson passage
// have actions. A sideways swipe or the × dismisses other cards.
// The card sits centred in the conversation column, on the companion's axis.

import { useRef, useState } from "react";

import { BOX_CARD_DISMISS_OP, BOX_CARD_FOLLOW_OP, type BoxItemCard } from "../../../box/card";
import { useT } from "../../../i18n";
import type { CardComponentProps, CardRegistryFor } from "../chat/chatParts";
import { cn } from "../lib/utils";
import { CoverText } from "../markdown/CoverText";
import { boxCover, isDismissSwipe, originLabel } from "./box-cards";

export function BoxCard({ payload, dispatch }: CardComponentProps<BoxItemCard>) {
	const t = useT();
	const { item, pinned, canFollow } = payload;
	const from = useRef<{ x: number; y: number; touch: boolean } | null>(null);
	const [swiped, setSwiped] = useState(false);
	const [gone, setGone] = useState(false);
	if (gone) return null;

	const dismiss = () => {
		setGone(true);
		dispatch({ kind: "mutate", op: BOX_CARD_DISMISS_OP });
	};
	const className =
		"flex w-full flex-col items-start gap-1 rounded-2xl border border-border-soft bg-card px-3.5 py-2.5 text-left shadow-raised coarse:min-h-[44px]";
	const cover = (
		<>
			<span className={cn(
				"text-[11px] font-medium uppercase tracking-wider",
				item.needsDecision ? "text-accent-line" : "text-faint-foreground",
			)}>
				{item.needsDecision ? t("shell.companion.needsDecision") : t("shell.box.cardKicker")}
			</span>
			<span className="line-clamp-3 pr-5 text-[14px] leading-snug text-foreground"><CoverText text={boxCover(item)} /></span>
			<span className="text-[12px] text-muted-foreground">{originLabel(item.origin, payload.bookTitle)}</span>
		</>
	);

	return (
		<div
			className="group relative mx-auto w-full max-w-md"
			data-box-item={item.id}
			onPointerDown={(event) => {
				from.current = { x: event.clientX, y: event.clientY, touch: event.pointerType !== "mouse" };
				setSwiped(false);
			}}
			onPointerUp={(event) => {
				const start = from.current;
				from.current = null;
				if (!start || !start.touch || pinned) return;
				if (isDismissSwipe(event.clientX - start.x, event.clientY - start.y)) {
					setSwiped(true);
					dismiss();
				}
			}}
		>
			{pinned || canFollow ? (
				<button
					type="button"
					className={cn(className, FOLLOWABLE)}
					onClick={() => {
						if (!swiped) dispatch({ kind: "mutate", op: BOX_CARD_FOLLOW_OP });
					}}
				>
					{cover}
				</button>
			) : <div className={className}>{cover}</div>}
			{!pinned && (
				<button
					type="button"
					aria-label={t("shell.action.dismiss")}
					className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md text-[14px] leading-none text-muted-foreground coarse:h-11 coarse:w-11 can-hover:opacity-0 can-hover:group-hover:opacity-100 focus-visible:opacity-100 can-hover:hover:bg-muted"
					onClick={dismiss}
				>
					×
				</button>
			)}
		</div>
	);
}

// A card that can be followed answers the pointer: a firmer edge and lift on
// hover, and a small press on the spring.
const FOLLOWABLE =
	"transition-[box-shadow,border-color,background-color,transform] duration-fast ease-standard active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100 can-hover:hover:border-border can-hover:hover:bg-muted-faint can-hover:hover:shadow-raised-hover";

export const BOX_CARD_REGISTRY: CardRegistryFor<"box-item"> = {
	"box-item": BoxCard,
};
