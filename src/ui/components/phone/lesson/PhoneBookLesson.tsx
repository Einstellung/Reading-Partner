// Learn on the phone's EPUB reader (docs/77, docs/82): the book's conversation,
// or a passage's, as a sheet over the reader that stays mounted underneath so
// the page is where it was on the way back. The strip of page left above the
// sheet is its scrim: a tap there closes it, as the reader's back key in
// Lumen's row does.
//
// The conversation is the CallView the iPad draws, at phone sizing: no title
// row, the passage quoted at its top when the conversation is about one,
// the chapter focus as a row, no dictation. The session lives in
// use-book-lesson.ts; this file binds it.
//
// Citations are chips and quote blocks that jump (no CitationModeContext here —
// "quote" is the PDF lesson's, where there is no page to jump to).

import { useT } from "../../../../i18n";
import { IconHeadphones } from "../../audiobook/icons";
import CallView from "../../chat/call/CallView";
import ChapterFocusBar from "../../chat/call/ChapterFocusBar";
import {
  CitationContext,
  FigureContext,
  PrepSlugContext,
  QuoteCheckContext,
} from "../../markdown/Markdown";
import { PHONE_ROW_PX } from "../../companion/phone-row";
import { BLEED_STYLE, SAFE_BOTTOM } from "../../base/safe-frame";
import { useReaderChatBox, type ReaderBoxBinding } from "../../companion/use-chat-box";
import { Button } from "../../ui/button";
import type { BookLesson } from "./use-book-lesson";

export default function PhoneBookLesson(props: {
  bookId: string;
  title: string;
  lesson: BookLesson;
  // The words a passage's conversation is about; null for the book's.
  quote: string | null;
  audiobookChip?: { label: string; onOpen: () => void };
} & ReaderBoxBinding) {
  const t = useT();
  const { lesson } = props;
  const call = lesson.call;
  const chatBox = useReaderChatBox(call ? {
    key: props.bookId,
    threadId: call.threadId,
    ensure: () => lesson.ensureAsideRecord(call),
  } : undefined, call?.messages ?? [], props);
  if (!call) return null;

  const quote = props.quote?.replace(/\s+/g, " ").trim() || null;
  const header = (
    <>
      {/* No title row: the way back to the page is the reader's back key in
          Lumen's row (PhoneReaderBar lessonUp), the strip of page above, and
          the edge swipe. */}
      <div className="mx-auto mt-2 mb-1 h-1 w-8 flex-none rounded-full bg-border" aria-hidden />
      {quote && (
        <blockquote
          data-lesson-quote
          className="m-0 mx-4 mt-3 flex-none rounded-r-lg border-l-[3px] border-accent-line bg-muted px-3 py-2 font-display text-[15px] leading-snug text-foreground"
        >
          <span className="line-clamp-3">{quote}</span>
        </blockquote>
      )}
      {lesson.focus && <ChapterFocusBar {...lesson.focus} row />}
    </>
  );

  const audiobookChip = call.isBook && !call.aside ? props.audiobookChip : undefined;
  const footer = call.error || audiobookChip ? (
    <div className="mb-2 flex flex-wrap justify-center gap-2">
      {call.error && (
        <Button variant="outline" size="sm" className="rounded-full" onClick={lesson.retry}>
          {t("phone.bookLesson.retry")}
        </Button>
      )}
      {audiobookChip && (
        <Button
          data-audiobook-trigger="phone-lesson-chip"
          variant="secondary"
          size="chip"
          className="rounded-full gap-1.5"
          onClick={audiobookChip.onOpen}
        >
          <IconHeadphones size={14} />
          {audiobookChip.label}
        </Button>
      )}
    </div>
  ) : undefined;

  return (
    <CitationContext.Provider value={lesson.onCitation}>
    <PrepSlugContext.Provider value={lesson.sources}>
    <FigureContext.Provider value={lesson.figureHost}>
    <QuoteCheckContext.Provider value={lesson.quoteCheck}>
      <div className="absolute z-10 bg-black/25" style={BLEED_STYLE} data-testid="lesson-scrim" onClick={lesson.back} />
      <div
        className="absolute inset-x-0 z-10 flex flex-col overflow-hidden rounded-t-2xl bg-chat-surface shadow-[0_-8px_30px_rgba(0,0,0,0.14)]"
        // Clear of Lumen's row above it; his call circle or card stands over it (companion/phone-row.ts).
        // The sheet's paper runs on under the home indicator and pads itself by
        // it, as the shell's p-safe did when the sheet stopped above it.
        style={{
          height: `calc(min(85%, 100% - ${PHONE_ROW_PX}px) + ${SAFE_BOTTOM})`,
          bottom: `calc(-1 * ${SAFE_BOTTOM})`,
          paddingBottom: SAFE_BOTTOM,
        }}
        aria-label={t("phone.bookLesson.ariaLabel")}
      >
        <CallView
          messages={chatBox.messages}
          voiceThread={{ key: props.bookId, threadId: call.threadId }}
          focusComposerRef={chatBox.focusComposerRef}
          revealLatest={chatBox.revealLatest}
          onCardAction={chatBox.onCardAction}
          onSend={lesson.send}
          allowDictationAudio
          // No hang-up on this sheet: Done, the page above it and the edge
          // swipe are the way out, and all three leave the call open behind
          // the page.
          onHangUp={lesson.back}
          streaming={lesson.streaming}
          onStop={lesson.stop}
          scalable={false}
          emptyTitle={props.title}
          placeholder={quote ? t("phone.bookLesson.passagePlaceholder") : t("phone.bookLesson.placeholder")}
          emptyNote={lesson.note}
          stickKey={call.threadId}
          header={header}
          {...(footer ? { footer } : {})}
        />
      </div>
    </QuoteCheckContext.Provider>
    </FigureContext.Provider>
    </PrepSlugContext.Provider>
    </CitationContext.Provider>
  );
}
