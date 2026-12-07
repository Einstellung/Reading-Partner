// The composer's voice-input default (src/ui/components/chat/Composer.tsx, composer-voice.ts).
// iOS opens on the on-device dictation bar with a switch to the keyboard, macOS 26+ shows the
// keyboard row with the round push-to-talk mic button once capability resolves, and Windows,
// Linux, Android, and macOS < 26 show neither. Covered two ways — the pure prop resolver, and
// static renders proving which controls are in (or out of) the DOM. Run: bun test.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { renderToStaticMarkup } from "react-dom/server";
import { Composer } from "../../../src/ui/components/chat/Composer";
import { resolveComposerVoice } from "../../../src/ui/components/chat/composer-voice";
import { loadVoiceCapability, resetVoiceCapability } from "../../../src/platform/app/voice-capability";

// A spy rather than mock.module: the preload takes it back down between cases,
// so this file cannot decide what platform the files after it run on
// (docs/pitfall/171, 119).
let host: os.Platform = "linux";

beforeEach(() => {
  resetVoiceCapability();
  host = "linux";
  spyOn(os, "platform").mockImplementation(() => host);
});

afterEach(() => resetVoiceCapability());

// The macOS mic button's title/aria-label; its presence in the markup means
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

test("resolveComposerVoice: a host without capability hides the mic whatever the prop says", () => {
  expect(resolveComposerVoice(undefined, false)).toBeNull();
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, false)).toBeNull();
});

test("macOS renders the keyboard mic button once capability resolves true", async () => {
  host = "macos";
  const before = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
  expect(before).not.toContain(MIC);
  expect(before).toContain("<textarea");

  await loadVoiceCapability((async () => ({ call: true })) as <T>() => Promise<T>);
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
  expect(html).toContain(MIC);
  expect(html).toContain("<textarea");
  expect(html).not.toContain(SWITCH_LABEL);
  expect(html).not.toContain(BAR);
});

test("the conversation composer carries the mic button on capable macOS too", async () => {
  host = "macos";
  await loadVoiceCapability((async () => ({ call: true })) as <T>() => Promise<T>);
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" pill conversation />);
  expect(html).toContain(MIC);
  expect(html).toContain("<textarea");
});

test("Composer hides the macOS mic when explicitly disabled with voice={false}", async () => {
  host = "macos";
  await loadVoiceCapability((async () => ({ call: true })) as <T>() => Promise<T>);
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

test("hosts without on-device dictation show no voice control", () => {
  for (const h of ["linux", "windows", "android"] as const) {
    host = h;
    const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
    expect(html).not.toContain(MIC);
    expect(html).not.toContain(SWITCH_LABEL);
    expect(html).not.toContain(BAR);
    expect(html).toContain("<textarea");
  }
});