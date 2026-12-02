// Every reader's way into the book's lesson from the page: read the passage at
// the top of the screen, let lesson-entry.ts decide whether it is a new stop,
// and fly it in when it is. The shells (App.tsx for the iPad and the desk,
// use-book-lesson.ts for the phone's EPUB) supply where the page is and how
// their session opens a thread; this is the same for both.

import type { Fulltext } from '../../../../fulltext';
import { t } from '../../../../i18n';
import { capturePassage, paneTopRect, type Rect } from '../../../../reading/session/reading-here-dom';
import {
	chapterAtPage,
	pageTextPassage,
	readingHere,
	readingHereText,
	type ReadingHere,
} from '../../../../reading/session/reading-here';
import {
	enterLessonFromReading,
	resolveBookThread,
	type LessonEntryResult,
} from '../../../../reading/session/lesson-entry';
import type { Thread } from '../../../../platform/app/threads';
import type { TopPassage } from '../../../../platform/app/reader-contract';
import type { Bring } from '../../../../reading/session/use-call';
import { flyPassage } from './passage-flight';

export interface LessonDoorHost {
	bookId: string;
	// The page on screen: 0-based index and the label the top bar prints.
	pageIndex: number | null;
	pageLabel: string | null;
	fulltext: Promise<Fulltext | null> | null;
	// What covers the top of the page (the reader's top bar), in px.
	topInset: number;
	// The reader view's own reading of the top of the page
	// (ViewInstance.topPassage), when a view is up.
	topPassage: TopPassage | null;
	// The reading pane, where a passage the view could not place starts.
	pane: Element | null;
	// The conversation's box once it is up, faded in under the flight.
	stage(): Element | null;
	cancelled(): boolean;
}

export interface LessonDoorSession {
	// The book's call when it is the open one, on screen or parked.
	openBookCall(): { messages: readonly { role: string; readingHere?: ReadingHere }[] } | null;
	showOpenCall(): void;
	reopenThread(thread: Thread, bring?: Promise<Bring | null>): void;
	send(text: string, extra: { readingHere: ReadingHere }): void;
	unreadable(): void;
}

/** The line the model is told the reader said with a passage. */
export function bringFor(here: ReadingHere): Bring {
	const line = here.label
		? t('chat.lesson.readingHereLine', { page: here.label })
		: t('chat.lesson.readingHereLineNoPage');
	return { text: readingHereText(here, line), readingHere: here };
}

/** The passage on screen and where it sits, or null when there is none to read. */
export async function captureReadingHere(
	host: LessonDoorHost,
): Promise<{ here: ReadingHere; from: Rect } | null> {
	// The box first, while the page is exactly as the reader left it.
	const captured = await capturePassage(host.topPassage, host.topInset);
	const fulltext = (await host.fulltext) ?? null;
	// The paragraph can sit on the sheet below the one the top bar names (the
	// foot of one page is still above it on screen): its own page wins.
	const onShown = captured !== null && captured.pageIndex !== host.pageIndex;
	const index = captured ? captured.pageIndex : host.pageIndex;
	const page = index === null ? null : index + 1;
	const label = onShown && page !== null ? String(page) : host.pageLabel;
	const chapter = fulltext ? chapterAtPage(fulltext.outline, page) : null;
	const text =
		captured?.text ?? (fulltext && page !== null ? pageTextPassage(fulltext.pages[page - 1] ?? '') : null);
	if (!text) return null;
	const here = readingHere({ quote: text, page, label, chapter });
	if (!here) return null;
	return { here, from: captured?.rect ?? paneTopRect(host.pane, host.topInset) };
}

export async function enterLesson(host: LessonDoorHost, session: LessonDoorSession): Promise<LessonEntryResult> {
	// Started before anything else, so the box is read off the page as the
	// reader left it; the conversation does not wait for the rest.
	const captured = captureReadingHere(host).catch((e: unknown) => {
		console.warn('reading here: no passage', e);
		return null;
	});
	const result = await enterLessonFromReading(
		{ bookId: host.bookId, here: captured.then((c) => c?.here ?? null), cancelled: host.cancelled },
		{
			resolveBookThread,
			openBookCall: session.openBookCall,
			showOpenCall: session.showOpenCall,
			openThread: (thread, bring) => session.reopenThread(thread, bring.then((h) => (h ? bringFor(h) : null))),
			bring: (h) => {
				const b = bringFor(h);
				session.send(b.text, { readingHere: b.readingHere });
			},
			unreadable: session.unreadable,
		},
	);
	const flight = await captured;
	if (result === 'brought' && flight) {
		flyPassage({ from: flight.from, text: flight.here.quote, key: flight.here.key, stage: host.stage });
	}
	return result;
}
