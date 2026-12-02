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
					key={chip.label}
					variant="outline"
					size={size}
					className="rounded-full"
					onClick={() => onSend(chip.text)}
				>
					{chip.label}
				</Button>
			))}
		</div>
	);
}
