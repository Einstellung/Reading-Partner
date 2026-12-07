// Opening the microphone for a pass, in one place because both doors into a
// rehearsal need it (docs/44) and getting it wrong is silent: the source has to
// be recording before the reader starts talking, or the opening words are lost.
//
// A source that cannot be built is null, not a throw. A run with no words in it
// is a run (reading/rehearsal) — no on-device dictation on this machine is an
// ordinary state, and never a reason to refuse to put the note on screen.

import type { GlossarySource } from "../../../ai/voice/glossary";
import { createTranscriptSource, type TranscriptSource } from "../../../reading/rehearsal";

// The talk's name and whatever proper names the caller can give in advance go in
// as the recognizer's hot words.
export function openTranscriptSource(glossary: GlossarySource): Promise<TranscriptSource | null> {
  return createTranscriptSource({ glossary }).catch((e: unknown) => {
    console.warn("no transcript for this rehearsal", e);
    return null;
  });
}
