# The passage at the top of the page: handoff

Branch `proto/lumen-voice-here` (from `proto/lumen-voice-lesson`).

## Done

`ViewInstance.topPassage(opts?: { topInset?: number }): Promise<ScreenPassage | null>` in
`src/platform/app/reader-contract.ts` (`ScreenPassage = { text, pageIndex, rect: ScreenRect }`),
also on `FlowReaderView`. Implemented by the EPUB desk (`reading/epub/paged/reader-view.ts`), the
PDF engine (`reading/engine/wire-engine.ts` via `EmbedPdfHandle.topPassage`), and both phone views
(`reading/epub/flow/flow-view.ts`, `paged-view.ts`). Which block wins is
`reading/engine/top-passage.ts` (rule in its head comment, tests in
`tests/reading/engine/top-passage.test.ts`); EPUB lines come from `reading/epub/top-passage-dom.ts`,
PDF paragraphs from `reading/engine/pdf-passage.ts`. `reading-here-dom.ts` now only asks the view;
`enter-lesson.ts` takes `topPassage` on the host and uses the passage's own page. Pitfall 732.

Verified headless (desktop 1440x900, iPad 1180x820 touch): three positions in Frankenstein ch. 5
each brought the paragraph whose first line was at the top ("How can I describe", "Oh! No mortal",
"Nothing could equal"); the flight's first frame sits on the paragraph's box. PDF (Newton, page 2
middle, desktop) brought the paragraph whose last eight lines fill the top of the screen, which is
what the more-than-half rule says; its opening is above the screen.

## Not done

- Phone 393x852 (Learn entry) not run: the script still does not find the phone's Contents button.
- PDF on iPad not run.
- The demo vite server does not see edits in a `.claude/worktrees/*` checkout on this branch (the
  watcher fix is on `feat/demo-mode` c15fc452); restart it after every edit.
