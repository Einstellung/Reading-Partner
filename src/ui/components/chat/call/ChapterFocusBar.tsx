// The current chapter and an optional preparation hint (docs/09). Preparation
// can run before the conversation has a chapter to name.

import { useT } from '../../../../i18n';
import { IconClose } from '../../base/icons';
import { cn } from '../../lib/utils';
import { chapterFocusLabel, prepProgressLabel, type ChapterFocus } from './chapterFocus';
import { Button } from '../../ui/button';

export interface ChapterFocusBarProps extends ChapterFocus {
	// Drop the focus. Absent = the line only states it.
	onClear?(): void;
	// How far this book's preparation has got. Passed only while a run is going;
	// absent = nothing is being prepared and the line says nothing about it.
	prep?: { done: number; total: number } | null;
	// The phone's lesson places this against the leading edge under its title.
	row?: boolean;
}

export default function ChapterFocusBar({ onClear, prep, row, ...focus }: ChapterFocusBarProps) {
	const t = useT();
	const label = chapterFocusLabel(focus, t);
	const prepLabel = prepProgressLabel(prep, t);
	if (!label && !prepLabel) return null;
	return (
		<div className={cn('flex min-h-8 max-w-full flex-none items-center gap-1.5 text-xs tabular-nums', row && 'w-full px-4')}>
			{label && <span className="min-w-0 truncate text-muted-foreground" title={label}>{label}</span>}
			{prepLabel && (
				<span className={cn('min-w-0 truncate text-[11px] text-faint-foreground', label && 'max-w-[45%]')} title={prepLabel}>
					{label ? `· ${prepLabel}` : prepLabel}
				</span>
			)}
			{label && onClear && (
				<Button
					type="button"
					variant="ghost"
					size="badge"
					title={t('chat.call.clearFocus')}
					aria-label={t('chat.call.clearFocus')}
					onClick={onClear}
					className="h-9 w-9 flex-none text-muted-foreground"
				>
					<IconClose size={16} />
				</Button>
			)}
		</div>
	);
}
