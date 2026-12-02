// The lesson's two standing chips over the composer (docs/74): what a reader
// would have said, sent as their own words (lesson-chips.ts). Shared by the phone PDF lesson's wording and the book's lesson
// on every reader that draws the page.

import { lessonChips } from './lesson-chips';
import { Button } from '../../ui/button';

export default function LessonChips({ onSend, size = 'lg' }: { onSend(text: string): void; size?: 'sm' | 'lg' }) {
	return (
		<div className="mb-2 flex flex-wrap gap-2" data-lesson-chips>
			{lessonChips().map((chip) => (
				<Button
					type="button"
					key={chip.label}
					variant="ghost"
					size={size}
					className="h-9 rounded-full bg-background px-3.5 py-0 text-muted-foreground shadow-[0_2px_12px_rgb(0_0_0/0.05)] active:bg-muted"
					onClick={() => onSend(chip.text)}
				>
					{chip.label}
				</Button>
			))}
		</div>
	);
}
