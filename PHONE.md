# Lumen's row on the phone: handoff

Branch `proto/lumen-voice-phone` (from `proto/lumen-voice`), not for main until the user has looked.

## Done

- `companion/phone-row.ts` (tests in `tests/ui/components/companion/phone-row.test.ts`): the 58px row, which
  screen draws it (`phoneRowUse`: home and meals start under a row PhoneApp draws, the shelf draws it as its
  header's first row, the book and the PDF lesson have none), when Lumen and the call key show over a book,
  and two shared values: `phoneLumen` (at the top / in a call, from LumenTop) and `readerWantsLumen`
  (bars or lesson up, from PhoneReader).
- Home: the settings key moves into the row at the left. Shelf: back link in the row, the action
  (new topic / import) beside the title. The dead `paddingTop: 52` on `<main>` is gone (pitfall 736).
- Phone small head 30px with a one-line pill (name · status); in a call at small size the pill (hang up,
  mic) lies across the row.
- Reader: Lumen and the call key come and go with the bars; the top bar becomes the row (back, page line).
  In a call the page moves down by the row, Lumen stays, the pill hides until the bars come up or he grows.
- Learn sheet: height capped at `100% - row`. Door conversation sheet: its top bar is the row
  (close at the left), Lumen stays over it.
- Landscape full-stage head shrinks with the height so the transcript line stays clear.

## Not done / open

- Settings is a full-screen dialog under Lumen's z layer: Lumen and the call key show over it, its
  「完成」 sits under the call key with no overlap but close.
- Tapping Lumen on the home screen in a call grows him to the 130px circle, which covers the home
  title (the floating mid size, as designed); there is no way into the door conversation during a call
  from the phone.
- The call result card and the error line still drop under Lumen over the content.
- The worktree's vite watcher misses edits made with `sed -i` (new inode); restart the server after them.
