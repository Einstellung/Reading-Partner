// The lesson's two standing chips, minus React (LessonChips.tsx draws them).
// The phone PDF lesson and the book's lesson on every reader share them, so they
// sit here, under both: phone/lesson imports chat/call, never the other way.

import { t } from '../../../../i18n';

// The two chips that sit over the composer for the whole lesson. A chip sends a
// message in the reader's own words rather than a command — the model is being
// told something, not operated (docs/09) — so each carries both the label and
// the line it sends.
export interface LessonChip {
  label: string;
  text: string;
}

// A function rather than a hoisted constant, so the chips are in the language
// the reader has the app set to right now, not the one it launched in.
export function lessonChips(): readonly LessonChip[] {
  return [
    { label: t('phone.lessonView.chipDontFollowLabel'), text: t('phone.lessonView.chipDontFollowText') },
    { label: t('phone.lessonView.chipSkipLabel'), text: t('phone.lessonView.chipSkipText') },
  ];
}
