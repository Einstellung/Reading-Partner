// ReadingPipCard: the picture-in-picture position card shown in the top-right
// during a call's main-screen state (docs/03). It shows the content the call is
// about, shrunk to a card; click swaps that content back to full screen. If its
// rail is too narrow to hold the full card, the compact card fits in the header. Used by
// both the reader call (book title + page + marked passage) and the info call
// (article title + source + one-liner) — the caller supplies the badge and body
// as nodes so each keeps its own look. Tailwind-only.

import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';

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
		<button
			type="button"
			onClick={onClick}
			aria-label={hoverLabel}
			title={hoverLabel}
			className="group pointer-events-auto absolute top-1.5 right-0 box-border flex h-11 w-48 flex-col justify-center gap-0.5 rounded-xl border border-black/10 bg-popover px-3 text-left shadow-sm hover:border-black/20 hover:shadow-md @min-[15rem]/reading-pip:top-3 @min-[15rem]/reading-pip:h-[120px] @min-[15rem]/reading-pip:w-60 @min-[15rem]/reading-pip:justify-start @min-[15rem]/reading-pip:gap-1.5 @min-[15rem]/reading-pip:p-3 @min-[15rem]/reading-pip:shadow-[0_6px_24px_rgba(0,0,0,0.16)] @min-[15rem]/reading-pip:hover:shadow-[0_10px_32px_rgba(0,0,0,0.22)]"
		>
			<div className="flex items-baseline justify-between gap-2">
				<span className="truncate text-[13px] font-medium text-neutral-800">{title}</span>
				{badge}
			</div>
			{body && <div className="hidden @min-[15rem]/reading-pip:block">{body}</div>}
			<span className="truncate text-[11px] text-neutral-500 transition-opacity @min-[15rem]/reading-pip:mt-auto @min-[15rem]/reading-pip:can-hover:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
				{hoverLabel}
			</span>
		</button>
	);
}
