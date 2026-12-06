// The composer's voice-input default (src/ui/components/chat/Composer.tsx, composer-voice.ts). Voice is a base
// capability: the desktop gets the hold-to-talk mic (record, STT, cleanup) and
// iOS opens on the on-device dictation bar with a switch to the keyboard
// (docs/15), unless a caller explicitly opts out. Covered two ways — the pure prop resolver, and a static render that
// proves the control is actually in (or out of) the DOM. Run: bun test.

import { beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { renderToStaticMarkup } from "react-dom/server";
import { Composer } from "../../../src/ui/components/chat/Composer";
import { resolveComposerVoice } from "../../../src/ui/components/chat/composer-voice";

// Which host the render tests stand in for. Desktop capture is a Rust command
// compiled `#[cfg(desktop)]` and iOS dictation exists only on iOS, so without a
// platform the composer would rightly hide both (see hasNativeRecorder and
// hasOnDeviceDictation).
//
// A spy rather than mock.module: the preload takes it back down between cases,
// so this file cannot decide what platform the files after it run on
// (docs/pitfall/171, 119).
let host: os.Platform = "linux";

beforeEach(() => {
  host = "linux";
  spyOn(os, "platform").mockImplementation(() => host);
});

// The desktop mic button's title/aria-label; its presence in the markup means
// the mic rendered.
const MIC = "Hold to talk";
// The iOS toggle out of dictation, and the bar it opens on.
const SWITCH_LABEL = "Switch to keyboard";
const BAR = "Hold to Talk";

test("resolveComposerVoice: mic is on by default, glossary defaults empty", () => {
  expect(resolveComposerVoice(undefined, true)).toEqual({ glossary: "" });
});

test("resolveComposerVoice: an enrichment object keeps the mic on and carries the glossary", () => {
  expect(resolveComposerVoice({ glossary: "Attention Is All You Need" }, true)).toEqual({
    glossary: "Attention Is All You Need",
  });
});

test("resolveComposerVoice: only voice={false} disables the mic", () => {
  expect(resolveComposerVoice(false, true)).toBeNull();
});

test("resolveComposerVoice: a host with no recorder hides the mic whatever the prop says", () => {
  expect(resolveComposerVoice(undefined, false)).toBeNull();
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, false)).toBeNull();
});

test("Composer renders the desktop mic by default with no voice prop", () => {
  for (const desktop of ["linux", "macos", "windows"] as const) {
    host = desktop;
    const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
    expect(html).toContain(MIC);
    expect(html).not.toContain(SWITCH_LABEL);
  }
});

test("the conversation composer carries the desktop mic too", () => {
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" pill conversation />);
  expect(html).toContain(MIC);
});

test("Composer hides the mic when explicitly disabled with voice={false}", () => {
  const html = renderToStaticMarkup(
    <Composer onSend={() => {}} placeholder="Ask…" voice={false} />,
  );
  expect(html).not.toContain(MIC);
});

test("iOS opens on the dictation bar, with the keyboard switch and no desktop mic", () => {
  host = "ios";
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
  expect(html).toContain(SWITCH_LABEL);
  expect(html).toContain(BAR);
  expect(html).not.toContain("<textarea");
  expect(html).not.toContain(MIC);

  expect(
    renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" voice={false} />),
  ).not.toContain(SWITCH_LABEL);
});

test("a host with neither shows no voice control", () => {
  host = "android";
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
  expect(html).not.toContain(MIC);
  expect(html).not.toContain(SWITCH_LABEL);
  expect(html).not.toContain(BAR);
  expect(html).toContain("<textarea");
});
