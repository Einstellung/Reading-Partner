// Which machine hears the rehearsal (docs/44, docs/1021). Hosts with on-device
// dictation (iOS and macOS 26+) transcribe locally; other hosts record pages
// only and return null here, which is a legal run with its transcript empty
// (source.ts).

import {
  hasOnDeviceDictation,
  nativeDictation,
  releaseDictationMicrophone,
} from "../../ai/voice/dictation";
import { glossaryTerms, type GlossarySource } from "../../ai/voice/glossary";
import { loadSettings } from "../../platform/app/settings";
import { createDictatedTranscriptSource } from "./dictated-source";
import type { TranscriptSource } from "./source";

export interface TranscriptSourceHost {
  // Whether this host transcribes on device.
  onDevice: boolean;
  dictated(): Promise<TranscriptSource | null>;
}

export function chooseTranscriptSource(
  host: TranscriptSourceHost,
): Promise<TranscriptSource | null> {
  return host.onDevice ? host.dictated() : Promise.resolve(null);
}

export interface TranscriptSourceOptions {
  // The retell's proper names, built the same way the chat composer's glossary is
  // (ai/voice/glossary.ts). The on-device recognizer takes them as hot words.
  glossary?: GlossarySource;
}

// The source for the pass about to be given, or null when this host has no way
// to hear it.
export function createTranscriptSource(
  options: TranscriptSourceOptions = {},
): Promise<TranscriptSource | null> {
  return chooseTranscriptSource({
    onDevice: hasOnDeviceDictation(),
    dictated: async () => {
      // The language is the user's choice and not the device's (docs/15,
      // docs/pitfall/164): a recognizer given the wrong one does not transcribe
      // badly, it invents fluent sentences in the language it was given.
      // Settings that will not load leave it unset, which is the native side's
      // own fallback and not this file's.
      const locale = await loadSettings()
        .then((s) => s.dictationLocale)
        .catch(() => undefined);
      // Hot words. Which retell is being given is known before a word of it is
      // said, so the book's title and the outline's headings go in as
      // contextualStrings. Absent rather than empty when there are none
      // (plugins/voice/README.md).
      const terms = glossaryTerms(options.glossary ?? {});
      const dictation = nativeDictation({
        locale,
        contextualStrings: terms.length > 0 ? terms : undefined,
      });
      if (!dictation) return null;
      return createDictatedTranscriptSource({
        dictation,
        release: releaseDictationMicrophone,
      });
    },
  });
}
