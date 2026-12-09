// ChatPipCard: the picture-in-picture chat card shown in the top-right while
// reading is full-screen and a call is still live (docs/03). Click swaps the
// conversation back to full screen; the small ✕ closes it (a turn still running
// carries on). Tailwind-only.

import { useT } from '../../../../i18n';
import { IconClose, IconSparkle } from '../../base/icons';
import { Button } from '../../ui/button';

interface ChatPipCardProps {
	lastMessage: string | null;
	onClick(): void;
	onHangUp(): void;
}

export default function ChatPipCard({ lastMessage, onClick, onHangUp }: ChatPipCardProps) {
	const t = useT();
	return (
		<div
			role="button"
			tabIndex={0}
			onClick={onClick}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					onClick();
				}
			}}
			title="Back to conversation"
			className="group box-border flex w-60 cursor-pointer items-start gap-2 rounded-2xl border border-border-soft bg-card p-3 shadow-raised transition-colors can-hover:hover:bg-muted/50 active:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			<span className="mt-0.5 shrink-0 text-accent-line">
				<IconSparkle size={16} />
			</span>
			<span className="line-clamp-2 flex-1 text-xs leading-snug text-muted-foreground">
				{lastMessage ?? 'AI call ongoing'}
			</span>
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				aria-label={t('chat.call.close')}
				title={t('chat.call.close')}
				onClick={(e) => {
					e.stopPropagation();
					onHangUp();
				}}
				className="-mr-1.5 -mt-1.5 h-7 w-7 shrink-0 rounded-full text-faint-foreground can-hover:hover:bg-muted can-hover:hover:text-foreground coarse:h-11 coarse:w-11"
			>
				<IconClose size={13} />
			</Button>
		</div>
	);
}
