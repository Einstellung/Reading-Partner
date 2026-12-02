// ReadingPipCard: the picture-in-picture position card shown in the top-right
// during a call's main-screen state (docs/03). It shows the content the call is
// about, shrunk to a card; click swaps that content back to full screen. If its
// rail is wide enough, show a preview of the passage. The reader and info
// calls supply their own labels and preview content.

import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';
import { cn } from '../../lib/utils';
import { Button } from '../../ui/button';

interface ReadingPipCardProps {
	title: string;
	// Top-right label beside the title (reader: "p. 87"; info: a source tag).
	badge?: ReactNode;
	// The line(s) under the title (reader: the marked passage; info: the reason).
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
			className={cn(
				'pointer-events-auto h-9 w-48 max-w-full flex-col items-stretch gap-0.5 rounded-full bg-background px-3 py-0 text-left shadow-[0_2px_12px_rgb(0_0_0/0.05)] active:bg-muted',
				body && '@min-[15rem]/reading-pip:mt-1 @min-[15rem]/reading-pip:h-auto @min-[15rem]/reading-pip:w-60 @min-[15rem]/reading-pip:self-start @min-[15rem]/reading-pip:gap-1.5 @min-[15rem]/reading-pip:rounded-[1.25rem] @min-[15rem]/reading-pip:p-3',
			)}
		>
			<div className="flex min-w-0 items-baseline justify-between gap-2 leading-tight">
				<span className="min-w-0 truncate text-xs font-medium text-foreground">{title}</span>
				{badge && <span className="max-w-[60%] truncate">{badge}</span>}
			</div>
			{body && <div className="hidden @min-[15rem]/reading-pip:block">{body}</div>}
			<span className="truncate text-[11px] leading-tight text-muted-foreground">
				{hoverLabel}
			</span>
		</Button>
	);
}
