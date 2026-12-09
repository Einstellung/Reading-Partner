// ReadingPipCard: the picture-in-picture position card shown in the top-right
// during a call's main-screen state (docs/03). It shows the marked passage the
// conversation came from, shrunk to a card; click swaps back to that position
// in the book.

import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';
import { Button } from '../../ui/button';

interface ReadingPipCardProps {
	title: string;
	// Top-right label beside the title (reader: "p. 87"; info: a source tag).
	badge?: ReactNode;
	// The marked passage under the title.
	body?: ReactNode;
	// Return action at the card's foot; defaults to the reader wording.
	hoverLabel?: string;
	onClick(): void;
}

export default function ReadingPipCard({ title, badge, body, hoverLabel: hoverLabelProp, onClick }: ReadingPipCardProps) {
	const t = useT();
	const hoverLabel = hoverLabelProp ?? t('chat.call.backToReading');
	return (
		<Button
			type="button"
			variant="ghost"
			size="sm"
			onClick={onClick}
			aria-label={hoverLabel}
			title={title ? `${hoverLabel} · ${title}` : hoverLabel}
			className="pointer-events-auto flex h-auto w-full max-w-60 flex-col items-stretch justify-start gap-1.5 rounded-2xl border border-border-soft bg-card p-3 text-left leading-normal shadow-raised can-hover:hover:bg-muted/50 active:bg-muted"
		>
			<div className="flex min-w-0 items-baseline justify-between gap-2 leading-tight">
				<span className="min-w-0 truncate text-xs font-medium text-foreground">{title}</span>
				{badge && <span className="shrink-0 max-w-[60%] truncate">{badge}</span>}
			</div>
			{body && <div className="min-w-0">{body}</div>}
			<span className="truncate text-[11px] leading-tight text-muted-foreground">
				{hoverLabel}
			</span>
		</Button>
	);
}
