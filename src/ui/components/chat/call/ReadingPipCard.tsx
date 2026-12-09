// ReadingPipCard: the picture-in-picture excerpt card shown in the top-right
// during a call's main-screen state (docs/03). Shows only the highlighted passage
// (with inline/display LaTeX rendered via KaTeX) so the reader always sees what
// was marked; click jumps back to that passage in the book.

import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';
import { CoverText } from '../../markdown/CoverText';
import { Button } from '../../ui/button';

interface ReadingPipCardProps {
	excerpt?: string;
	body?: ReactNode;
	// Kept for accessibility tooltip/aria context, not rendered inside the card.
	title?: string;
	hoverLabel?: string;
	onClick(): void;
}

export default function ReadingPipCard({ excerpt, body, title, hoverLabel: hoverLabelProp, onClick }: ReadingPipCardProps) {
	const t = useT();
	const hoverLabel = hoverLabelProp ?? t('chat.call.backToReading');
	const content = body ?? (excerpt ? <CoverText text={excerpt} /> : null);
	if (!content) return null;
	return (
		<Button
			type="button"
			variant="ghost"
			size="sm"
			onClick={onClick}
			aria-label={hoverLabel}
			title={title ? `${hoverLabel} · ${title}` : hoverLabel}
			className="pointer-events-auto flex h-auto w-full max-w-60 flex-col items-stretch justify-start rounded-2xl border border-border-soft bg-card px-3.5 py-2.5 text-left font-normal leading-relaxed shadow-raised can-hover:hover:bg-muted/50 active:bg-muted"
		>
			<div className="min-w-0 border-l-2 border-accent-line/50 pl-2.5">
				<div className="min-w-0 whitespace-normal break-words py-0.5 text-[13px] leading-relaxed text-foreground line-clamp-3 min-[1200px]:line-clamp-4 [&_.katex]:text-[1.05em] [&_.katex-display]:my-1 [&_.katex-display]:text-left">
					{content}
				</div>
			</div>
		</Button>
	);
}
