# Demo mode: handoff

Branch `feat/demo-mode`. Design doc: `docs/platform/726-演示模式.md`.

## Running

`bun run demo` serves http://127.0.0.1:5190/ (VITE_DEMO=1). A server started from
this worktree is running as PID 3296433 (bun) / 3296435 (vite); stop it with
`kill 3296433 3296435`. Edits now hot-reload in a worktree too (vite.config.ts
ignores only this checkout's own `.claude/`, pitfall 628); before that change the
server here served stale modules, which is what the "no default AI provider"
warning at boot was.

## Done

- Fake Tauri host, scenario data, faux AI, fake voice plugin (see 726).
- device.json carries the provider, models and `experiments.companion: true`, so
  Lumen and the box stand in the corner on every form.
- Box: `box.json` items seeded as `box/<id>.json` (source `turn`, origin the book's
  seeded book thread). Red box with 1, card "第 4 章的三句话" in the door chat.
- Frankenstein ch. 5 AI-pen underline ("I saw the dull yellow eye ...") with a
  two-round Chinese thread, made in the demo, read back with `__demo.read`, and
  copied into annotations.json / threads.json; the seed gives the thread the id
  the annotation's `aiThreadId` names. Verified after reload. Two reply rules
  (眼睛 / dull) added to replies.json for it.
- Thread `path` is the book id, as the thread store writes it.
- Newton PDF regenerated without the Wikisource header.
- Fake call checked on iPad (1180x820, touch) and phone (393x852, touch, mobile):
  starts from the waveform key, bar switches 在听/在说, both sides land in the door
  chat, hang-up returns to the composer. Lines land whole per turn, as in the real
  app. Hanging up mid-sentence appends the app's English "(interrupted — ...)" note.
- Headless checks of desktop/iPad/phone book chat, iPad/phone reader, iPad Newton,
  phone topic page: no console errors or warnings.

## Not done / noticed

- "在想" was never caught on screen: the faux model answers within a frame or two.
- Book chat shows "准备中 1/31" over the top of the conversation while the book is
  being indexed; real-app behaviour, not demo-specific.
