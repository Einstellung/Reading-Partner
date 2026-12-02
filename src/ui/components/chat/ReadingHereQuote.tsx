// The reader's "reading here" line (reading/session/reading-here.ts): the
// passage they brought in from the page, its opening sentence or two and its
// page. A tap goes back to the page and lights the passage up, the way a
// citation in a reply does (CitationContext is the same handler).

import { useContext } from 'react';
import type { ReadingHere } from '../../../platform/app/threads';
import { passageOpening } from '../../../reading/session/reading-here';
import { useT } from '../../../i18n';
import { CitationContext } from '../markdown/Markdown';

export default function ReadingHereQuote({ here, lg }: { here: ReadingHere; lg: boolean }) {
	const t = useT();
	const onCitation = useContext(CitationContext);
	const opening = passageOpening(here.quote);
	const page = here.page;
	const jump =
		onCitation && page !== null
			? () => onCitation({ kind: 'page', page, quote: opening.replace(/…$/, ''), keepPositionIfVisible: true })
			: undefined;
	const head = here.label ? t('chat.lesson.readingHereAt', { page: here.label }) : t('chat.lesson.readingHere');
	return (
		<button
			type="button"
			data-reading-here={here.key}
			onClick={jump}
			disabled={!jump}
			className={
				'box-border block max-w-[85%] cursor-pointer rounded-2xl border-0 bg-[var(--chat-bubble-bg,var(--color-muted-soft))] text-left text-neutral-900 disabled:cursor-default ' +
				(lg ? 'px-4 py-3' : 'px-3 py-2')
			}
		>
			<span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-accent-line">{head}</span>
			<span
				className={
					'block border-l-[3px] border-accent-line pl-3 font-display italic text-neutral-700 ' +
					(lg ? 'text-[calc(1rem*var(--chat-scale,1))] leading-[1.7]' : 'text-[14px] leading-snug')
				}
			>
				{opening}
			</span>
		</button>
	);
}
