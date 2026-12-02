# Lumen at the top: handoff

Branch `proto/lumen-voice-top` (from `feat/demo-mode`). Not for main until the user has looked.

## Running

Demo server from this worktree: `VITE_DEMO=1 vite --port 5191 --strictPort --host 127.0.0.1`,
running as PID 3313536 (`kill 3313536`; stop only that PID).
Open `http://127.0.0.1:5191/?scenario=lumen-voice`. The file watcher in this worktree did not pick up edits
(stale modules after an edit); restart the server after changing code.

- Desktop: a normal window, mouse.
- iPad: device emulation 1180x820 with touch.
- Phone: device emulation 393x852 with touch (or `?shell=phone`).

## Done

- `companion/LumenTop.tsx` replaces `CompanionCorner` in both shells: head + name pill at top centre
  (phone: pill under the head; wide: one line so it fits the 44px reader bar), case + count beside
  him, call key top right, in a call the pill (hang up, mute, grow/shrink; stacked on the phone,
  a row on the wide shell). Pill second line: 「记到 X」 for 2 s after the call starts or the place
  changes, then 「通话中」.
- Stages and taps are `companion/lumen-stage.ts` (tests in `tests/ui/components/companion/lumen-stage.test.ts`).
  Phone small/mid/half/full (tap grows, grip drags, shrink key); wide small/page/full (page = the
  reader's chat-main or the door page, Escape steps back, captured ahead of the shell's Escape).
- One head element is moved and resized with CSS transitions between stages.
- Half/full screens: `LumenCallScreen.tsx`, transcript `CallTranscript.tsx` + `transcript-reveal.ts`
  (character reveal, newest character grey), composer kept at half.
- `DoorChat` has a `page` form (full-page CallView, no header) used on iPad/desktop off the book.
- Reader hook: `companion/lumen-tap.ts` (`onLumenTapInReader(handler)` / `lumenTapInReader()`).
  App.tsx registers `openBookThread` (chat-main) while a book is open; PhoneReader registers
  `lesson.learn` (the Learn sheet). The lesson branch should replace these registrations.
- ReaderTopBar: tools left-aligned when Lumen is shown, spacer at the right sized by
  `--lumen-call-width` (LumenTop measures its key).
- Demo: `allowDemoVoiceCall()` in `platform/app/voice-capability.ts` lets the fake voice plugin hold
  a call on the desktop host; `demo/seed.ts` turns the `companion` experiment on;
  scenario `src/demo/scenarios/lumen-voice/voice.json` has a longer call.

## Not done / open

- Phone screens' own top bars still collide with Lumen and the call key (home title "Reading Partner"
  and its top-right button). The `paddingTop: 52` on PhoneApp's `<main>` had no visible effect on the
  home screen; find where the home/topic top bars are positioned and give Lumen a row there.
- The case's pull-out animation (case-motion.ts) is not carried over; the case is static beside him.
  The box is not seeded in the demo, so the case was not seen in screenshots.
- Mute is visual only: the voice plugin has no mute.
- A card arriving mid-call no longer pulls the door conversation up.
- The wide pill is a row, not a column, so it fits the 44px top bar.
- CompanionCorner and the corner modules (drag, lift, placement) are unmounted but not deleted.
- No pitfall written.
