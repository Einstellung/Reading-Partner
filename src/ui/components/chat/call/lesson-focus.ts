// The lesson's focus line when the reader came in from the page: where they
// were reading, "Now: <chapter> · p.N" — the phone lesson's wording
// (phone/lesson/lesson-view.ts lessonFocusLine), from the latest passage the
// conversation was brought (reading/session/reading-here.ts).

import { t } from '../../../../i18n';
import type { ReadingHere } from '../../../../platform/app/threads';

export function readingHereFocus(here: Pick<ReadingHere, 'chapter' | 'label'>): string {
	const title = here.chapter?.trim() || null;
	const page = here.label?.trim() || null;
	if (title && page) return t('phone.lessonView.nowWithPage', { title, page });
	if (title) return t('phone.lessonView.now', { title });
	return page ? t('phone.lessonView.now', { title: t('chat.lesson.readingHereAt', { page }) }) : t('chat.lesson.readingHere');
}
