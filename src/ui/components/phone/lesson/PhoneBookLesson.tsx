// Learn on the phone's EPUB reader (docs/77, docs/82): the book's conversation,
// or a passage's, as a sheet over the reader that stays mounted underneath so
// the page is where it was on the way back. The strip of page left above the
// sheet is its scrim: a tap there closes it, as Done does.
//
// The conversation is the CallView the iPad draws, at phone sizing: a title row
// with Done, the passage quoted under it when the conversation is about one,
// the chapter focus as a row, no dictation. The session lives in
// use-book-lesson.ts; this file binds it.
//
// Citations are chips and quote blocks that jump (no CitationModeContext here —
// "quote" is the PDF lesson's, where there is no page to jump to).

import { useLayoutEffect } from "react";
import type { BoxItem } from "../../../../box/types";
import { useT } from "../../../../i18n";
import type { CardAction } from "../../chat/chatParts";
import CallView from "../../chat/call/CallView";
import ChapterFocusBar from "../../chat/call/ChapterFocusBar";
import LessonChips from "../../chat/call/LessonChips";
import { readingHereFocus } from "../../chat/call/lesson-focus";
import { PHONE_CHROME_LABEL } from "../../common/phone-chrome";
import {
  CitationContext,
  FigureContext,
  PrepSlugContext,
  QuoteCheckContext,
} from "../../markdown/Markdown";
import { PHONE_ROW_PX } from "../../companion/phone-row";
import { dismissBoxItem } from "../../companion/box-follow";
import { boxCardGesture } from "../../companion/box-timeline";
import { useChatBox, type ChatBoxTap } from "../../companion/use-chat-box";
import { Button } from "../../ui/button";
import type { BookLesson } from "./use-book-lesson";

export default function PhoneBookLesson(props: {
  title: string;
  lesson: BookLesson;
  // The words a passage's conversation is about; null for the book's.
  quote: string | null;
  boxTapRef?: { current: ChatBoxTap | null };
  onFollowBoxItem?: (item: BoxItem) => void;
}) {
  const t = useT();
  const { lesson, boxTapRef, onFollowBoxItem } = props;
  const call = lesson.call;
  const chatBox = useChatBox(call?.threadId ?? "", call?.messages ?? []);
  useLayoutEffect(() => {
    if (!boxTapRef || !call) return;
    boxTapRef.current = chatBox.tap;
    return () => { boxTapRef.current = null; };
  }, [boxTapRef, call, chatBox.tap]);
  if (!call) return null;
  const onCardAction = (cardId: string, action: CardAction) => {
    const gesture = boxCardGesture(cardId, action, chatBox.items);
    if (!gesture) return;
    if (gesture.kind === "follow") onFollowBoxItem?.(gesture.item);
    else {
      chatBox.dismiss(gesture.item.id);
      dismissBoxItem(gesture.item);
    }
  };

  const quote = props.quote?.replace(/\s+/g, " ").trim() || null;
  const header = (
    <>
      <div className="mx-auto mt-2 h-1 w-8 flex-none rounded-full bg-border" aria-hidden />
      <div className="grid min-h-12 flex-none grid-cols-[1fr_auto_1fr] items-center gap-2 px-3">
        <span className="col-start-2 min-w-0 truncate text-[15px] font-semibold text-foreground">
          {t("phone.bookLesson.title")}
        </span>
        <Button
          variant="link"
          className="group col-start-3 justify-self-end rounded-full p-0 text-[13px] font-medium text-muted-foreground"
          title={t("phone.bookLesson.backToPage")}
          aria-label={t("phone.bookLesson.backToPage")}
          onClick={lesson.back}
        >
          <span className={PHONE_CHROME_LABEL}>{t("phone.bookLesson.done")}</span>
        </Button>
      </div>
      {quote && (
        <blockquote
          data-lesson-quote
          className="m-0 mx-4 mt-3 flex-none rounded-r-lg border-l-[3px] border-accent-line bg-muted px-3 py-2 font-display text-[15px] leading-snug text-foreground"
        >
          <span className="line-clamp-3">{quote}</span>
        </blockquote>
      )}
      {lesson.here ? (
        <ChapterFocusBar chapter={readingHereFocus(lesson.here)} row />
      ) : (
        lesson.focus && <ChapterFocusBar {...lesson.focus} row />
      )}
    </>
  );

  // A failed turn stays on screen with the way to ask again (docs/03).
  const retry = call.error ? (
    <div className="mb-2 flex justify-center">
      <Button variant="outline" size="sm" className="rounded-full" onClick={lesson.retry}>
        {t("phone.bookLesson.retry")}
      </Button>
    </div>
  ) : undefined;
  // The lesson's two standing chips; a passage's conversation has none.
  const chips = call.isBook ? <LessonChips onSend={lesson.send} size="sm" /> : undefined;
  const footer =
    retry || chips ? (
      <>
        {retry}
        {chips}
      </>
    ) : undefined;

  return (
    <CitationContext.Provider value={lesson.onCitation}>
    <PrepSlugContext.Provider value={lesson.sources}>
    <FigureContext.Provider value={lesson.figureHost}>
    <QuoteCheckContext.Provider value={lesson.quoteCheck}>
      <div className="absolute inset-0 z-10 bg-black/25" data-testid="lesson-scrim" onClick={lesson.back} />
      <div
        data-lesson-stage
        className="absolute inset-x-0 bottom-0 z-10 flex flex-col overflow-hidden rounded-t-2xl bg-chat-surface shadow-[0_-8px_30px_rgba(0,0,0,0.14)]"
        // Clear of Lumen's row above it (companion/phone-row.ts).
        style={{ height: `min(85%, calc(100% - ${PHONE_ROW_PX}px))` }}
        aria-label={t("phone.bookLesson.ariaLabel")}
      >
        <CallView
          messages={chatBox.messages}
          focusComposerRef={chatBox.focusComposerRef}
          revealLatest={chatBox.revealLatest}
          onCardAction={onCardAction}
          onSend={lesson.send}
          // No hang-up on this sheet: Done, the page above it and the edge
          // swipe are the way out, and all three leave the call open behind
          // the page.
          onHangUp={lesson.back}
          streaming={lesson.streaming}
          onStop={lesson.stop}
          voice={false}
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
