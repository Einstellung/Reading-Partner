// The results open on screen during a call (docs/companion/136 "落盒"), above
// the box. The call goes on underneath them.

import { useT } from "../../../i18n";
import { withoutCitations } from "../../../platform/std/markdown-plain";
import { Markdown } from "../markdown/Markdown";
import { Button } from "../ui/button";
import type { FrontCard } from "../../../soul/voice/front/cascade";

export function CallResultCard({ card, onClose }: { card: FrontCard; onClose: () => void }) {
	const t = useT();
	return (
		<div className="pointer-events-auto flex min-h-0 w-[min(28rem,calc(100vw-2rem))] flex-col gap-2 rounded-lg border border-border bg-card p-3 text-card-foreground shadow-overlay">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs text-muted-foreground">#{card.number}</span>
				<Button variant="ghost" size="sm" onClick={onClose}>
					{t("shell.companion.callCardClose")}
				</Button>
			</div>
			{/* A call has no book open to jump to, so [p.N] tokens are dropped, not drawn as dead text. */}
			<div className="min-h-0 overflow-y-auto text-sm leading-relaxed">
				<Markdown text={withoutCitations(card.text)} />
			</div>
		</div>
	);
}

/** Two back at once share the height one card had. */
export function CallResultCards({ cards, onClose }: { cards: readonly FrontCard[]; onClose: (number: number) => void }) {
	return (
		<div className="flex max-h-[50vh] flex-col gap-2">
			{cards.map((card) => (
				<CallResultCard key={card.number} card={card} onClose={() => onClose(card.number)} />
			))}
		</div>
	);
}
