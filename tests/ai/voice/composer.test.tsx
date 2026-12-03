// The composer's voice-input default (src/ui/components/chat/Composer.tsx, composer-voice.ts).
// Voice input is on-device dictation only: desktop shows no mic button, and
// iOS shows the voice toggle unless a caller explicitly opts out with voice={false}.
// Run: bun test.

import { beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { renderToStaticMarkup } from "react-dom/server";
import { Composer } from "../../../src/ui/components/chat/Composer";
import { resolveComposerVoice } from "../../../src/ui/components/chat/composer-voice";

let host: os.Platform = "ios";

beforeEach(() => {
  host = "ios";
  spyOn(os, "platform").mockImplementation(() => host);
});

const SWITCH_LABEL = "Switch to voice";

test("resolveComposerVoice: enabled by default on capable hosts, glossary defaults empty", () => {
  expect(resolveComposerVoice(undefined, true)).toEqual({ glossary: "" });
});

test("resolveComposerVoice: an enrichment object keeps voice on and carries the glossary", () => {
  expect(resolveComposerVoice({ glossary: "Attention Is All You Need" }, true)).toEqual({
    glossary: "Attention Is All You Need",
  });
});

test("resolveComposerVoice: only voice={false} disables voice input", () => {
  expect(resolveComposerVoice(false, true)).toBeNull();
});

test("resolveComposerVoice: a host without on-device dictation returns null whatever the prop says", () => {
  expect(resolveComposerVoice(undefined, false)).toBeNull();
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, false)).toBeNull();
});

test("Composer renders the voice switch on iOS by default with no voice prop", () => {
  host = "ios";
  const html = renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />);
  expect(html).toContain(SWITCH_LABEL);
});

test("Composer hides the voice switch on desktop and when disabled with voice={false}", () => {
  host = "linux";
  expect(renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" />)).not.toContain(SWITCH_LABEL);

  host = "ios";
  expect(
    renderToStaticMarkup(<Composer onSend={() => {}} placeholder="Ask…" voice={false} />),
  ).not.toContain(SWITCH_LABEL);
});
