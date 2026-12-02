# Lesson from the page: handoff

Branch `proto/lumen-voice-lesson` (from `feat/demo-mode`), not for main until the user has seen it.

## Running

Demo server from this worktree: `VITE_DEMO=1 vite --port 5192 --strictPort --host 127.0.0.1`,
PID 3307192 (stop it with `kill 3307192`). Open
`http://127.0.0.1:5192/?scenario=lumen-lesson`, open Frankenstein, go to Chapter 5 from the
Outline, press the top-bar book button ("Learn this book with AI").

Headless check: `bash <scratchpad>/lesson/runall.sh` (scratchpad of the session that built
this; `FORMS="desktop ipad"` to narrow). Screenshots land in `<scratchpad>/lesson/shots/<form>/`.

## Entry function

`enterLesson(host, session)` in `src/ui/components/chat/call/enter-lesson.ts`: reads the passage
at the top of the page, calls `enterLessonFromReading` (`src/reading/session/lesson-entry.ts`,
pure, tested) and flies the passage in when it was new.

For a "Lumen pressed over the page" hook: call `openLessonDoor()` from
`src/reading/session/lesson-entry.ts`. It returns false when no reader registered a door (not in
a book), and the caller then opens Lumen's own conversation. App.tsx registers `openBookThread`
while a book is open; PhoneReader registers `lesson.learn`. CompanionCorner's press already
calls it.

Where the last passage is kept: on the thread. The newest reader line carrying `readingHere`
(`ThreadMessage.readingHere`, platform/app/threads.ts) is the position; `bringsPassage` compares
its `key` (page + first 64 chars of the paragraph). Same key = reopen only.

Prompt: `form: "lesson"` (platform/app/context.ts) turns on the phone lesson's quizzing lines
(end every stop on one real question; on "don't follow", explain and move on) without the
phone's no-page figure rule. App.tsx and use-book-lesson.ts pass it.

## Verified (headless, demo)

Desktop 1440x900 and iPad 1180x820 touch: book button -> passage row "Reading here · p.37",
focus line "Now: Chapter 5 · p.37", the two chips, scripted reply (explains, quotes p.37,
mentions the unread box card, ends on a concrete question); "I don't follow" -> scripted
re-explanation; X -> same page as before; same place again -> no second row; tapping the row ->
page 37 with the sentence highlighted. Transition frames ~40ms apart recorded. No console errors.

## Not done / broken

- `scripts/t.sh` is red (typecheck is green):
  - `tests/layering.test.ts`: 3 cycles. Likely `ui/components/chat/call/LessonChips.tsx` importing
    `phone/lesson/lesson-view` while phone imports chat. Move `lessonChips()` into chat/call (or
    the component into phone) and recheck the others the test prints.
  - `tests/app-wiring.test.ts` "every door back into a conversation hands over its record": it reads
    `openBookThread`'s body for `reopenThreadCall(`; the call now sits inside the io object. Update
    the test's expectation or keep a literal call.
  - `tests/ui/components/ui/overlay-z.test.tsx`: the flight copy uses `z-[70]`; take its layer from
    `ui/overlay.tsx`'s scale.
  - `tests/ui/components/phone/reader/phone-reader-render.test.tsx` (5 tests): Learn no longer opens
    synchronously enough; `captureReadingHere` awaits the fulltext promise before the thread opens.
    Open the thread first, or race the fulltext with a short timeout.
- Passage capture on the desktop/iPad paged EPUB reader does not reach the page DOM (no iframes and
  no open shadow roots were found in the document), so it falls back to page text from the top of
  the page: it brought "It was on a dreary night…" while "How can I describe…" was at the top of the
  screen, and the flight starts from the pane's top band instead of the paragraph. Fix: give the
  reader view a method that returns the top visible block's text and rect, and use it in
  `captureReadingHere`. Pitfall number 732 reserved for this; not written yet.
- The book button is dim while the lesson is parked in the corner card (`mayOpenBookThread`), so
  "read on, press again" only works through Lumen's press (or after X). In the demo reader the Lumen
  corner was not found by the script, so read-on re-entry is unverified.
- Phone (393x852): not run through; the script did not find the Contents button on the phone reader
  bar. PhoneBookLesson has the focus row, chips and `data-lesson-stage`; unverified on screen.
- The floating focus line still overlaps the transcript when scrolled; the background added in
  ChapterFocusBar did not show in the screenshots.
- Box card placed after the new row: only the scripted mention is there.
- prefers-reduced-motion path not exercised headless.
