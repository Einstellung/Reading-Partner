# Demo mode: handoff

Branch `feat/demo-mode`. Design doc: `docs/platform/726-演示模式.md`.

## Running

`bun run demo` serves http://127.0.0.1:5190/ (VITE_DEMO=1). A server started from
this worktree is running as PID 3285145 (vite; stop it with `kill 3285145`).

## Done

- Fake Tauri host (`src/demo/host.ts`): in-memory AppData, network plugins refuse,
  unknown commands answer null. pi-durable runs on MemoryStorage.
- Scenario data (`src/demo/scenarios/default/*.json`, books in `src/demo/books/`):
  Frankenstein (Gutenberg pg84, no images, 294 KB), Newton's 1672 letter (Wikisource
  transcription printed to PDF, 93 KB), Classics + 光学 topics, three cover-only
  Classics books, Chinese book-level history on chapters 4-5.
- Faux AI (`src/demo/ai.ts`) streaming from replies.json, tool steps run for real
  (read_pages verified on desktop).
- Fake voice plugin (`src/demo/voice.ts`) driven by voice.json.
- Tests: `tests/demo/fold.test.ts`, `tests/demo/scenario.test.ts`; layering entry.

Verified headless (screenshots in the session scratchpad): desktop home, reader,
book chat with a streamed faux reply; iPad home, topic, PDF reader; phone home and topic.

## Not done

- box.json is in the scenario but not seeded: the box store's file layout
  (`src/box/store.ts`, BOX_DIR "box") was not read yet. Seed it in `seed.ts`.
- annotations.json is empty: the AI-pen mark with its small thread is not in the
  scenario. Make one in the demo, read it back with `__demo.read("annotations-<id>.json")`
  and the matching threads file, and copy both into the scenario files.
- The fake voice call was not exercised in a browser yet (entry: long-press Lumen on
  iPad/phone). Check the event shapes against `src/soul/voice/conversation.ts` if it stalls.
- "observation distillation could not start: no default AI provider" still warns at
  boot although the book chat resolves its model; device.json may need another field.
- Newton PDF page 1 carries Wikisource header residue ("Volume 6, Number 80 ...
  sister projects"); regenerate it cutting everything before "A Letter of Mr.".
