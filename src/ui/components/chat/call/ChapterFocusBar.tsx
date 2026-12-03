// The current chapter, with a quiet preparation hint beside it (docs/09). The
// hint never stands alone and never counts: how far preparation has got is the
// sidebar's to show, and its toggle carries a dot while a run is going.

import { useT } from '../../../../i18n';
import { IconClose } from '../../base/icons';
import { cn } from '../../lib/utils';
import { chapterFocusLabel, type ChapterFocus } from './chapterFocus';
import { Button } from '../../ui/button';

export interface ChapterFocusBarProps extends ChapterFocus {
	// Drop the focus. Absent = the line only states it.
	onClear?(): void;
	// This book's preparation is running. Said only beside a chapter.
	preparing?: boolean;
	// The phone's lesson places this against the leading edge under its title.
	row?: boolean;
}

export default function ChapterFocusBar({ onClear, preparing, row, ...focus }: ChapterFocusBarProps) {
	const t = useT();
	const label = chapterFocusLabel(focus, t);
	if (!label) return null;
	return (
		<div className={cn('flex min-h-8 max-w-full flex-none items-center gap-1.5 text-xs', row && 'w-full px-4')}>
			<span className="min-w-0 truncate text-muted-foreground" title={label}>{label}</span>
			{preparing && (
				<span className="flex-none text-[11px] text-faint-foreground">· {t('chat.call.preparing')}</span>
			)}
			{onClear && (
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
