// The composer's voice input, the pure half (src/ui/components/chat/composer-voice.ts):
// which surfaces get on-device dictation. Run: bun test.

import { expect, test } from "bun:test";
import {
  composerVoiceDuringCall,
  resolveComposerVoice,
} from "../../../../src/ui/components/chat/composer-voice";

test("the mic is on unless the caller opts out or the host cannot", () => {
  expect(resolveComposerVoice(undefined, true)).toEqual({ glossary: "" });
  expect(resolveComposerVoice({}, true)).toEqual({ glossary: "" });
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, true)).toEqual({ glossary: "CD-LAM" });
  expect(resolveComposerVoice(false, true)).toBeNull();
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, false)).toBeNull();
});

test("hang-up restores the host's normal dictation policy", () => {
  expect(resolveComposerVoice(composerVoiceDuringCall(true), true)).toBeNull();
  expect(resolveComposerVoice(composerVoiceDuringCall(false), true)).toEqual({ glossary: "" });
  expect(resolveComposerVoice(composerVoiceDuringCall(false), false)).toBeNull();
});