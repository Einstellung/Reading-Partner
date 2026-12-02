# Lumen at the top on the iPad and desktop: polish handoff

Branch `proto/lumen-voice-wide` (from `proto/lumen-voice`, plus a cherry-pick of c15fc452 so the demo
seeds the box and the dev server inside a worktree sees edits). Not for main until the user has looked.

## Done

- Wide forms (`lumen-stage.ts` `wideForm`): `free` on screens with no bar (56px head, pill under it,
  the column beside the sidebar moved down by `--lumen-free-room`), `bar` in the reader and on
  conversation pages (30px head, one-line pill beside it, all inside the 44px bar), `full`.
  In the bar the call's keys are a plain row, so 44px touch buttons fit the bar.
- CallView without a header has a top band above the transcript: close/delete and the chapter line
  live in it, nothing scrolls under them. With `cornerCard` (reader chat-main, meals) the band is the
  reading card's height below a 84rem container width, so the card never covers the column.
- The lesson draws the box's open items as cards right after the newest "reading here" row
  (`box-timeline.ts withLessonBoxCards`); their follow and dismiss run through `box-follow.ts`, shared
  with LumenTop. The top-right card in the old screenshots was ReadingPipCard, not a box card.
- Head focus ring: round outline, only after Tab (`modalityAfter`); none after a press and Escape.
  Pitfall 737.

## Open

- At 1280x720 and on the iPad the tall band (144px) leaves a short transcript; a smaller reading
  card on narrow widths would give room back.
- Following a lesson box card that points at a page moves the reader under the conversation without
  bringing the page forward; not walked through.
- Keyboard: Tab, Enter on the head, Escape was reasoned, not walked headless.
