// The composer's voice input, the part that needs no React: whether a surface
// gets the mic, and which model polishes what it hears (Composer.tsx).

import type { CleanupModel } from '../../../ai/voice';
import type { ProviderId } from '../../../ai/providers';
import { toReasoning, type Settings } from '../../../platform/app/settings';

// Optional enrichment for the composer's built-in voice input. Voice input is
// on by default where supported; this only adds context. `glossary` carries the
// current surface's proper names (book title + outline, article title): the
// desktop's STT cleanup pass anchors mis-transcriptions on it, and iOS hands the
// terms to the recognizer as hot words. The cleanup model is derived from
// settings inside the composer, not passed here.
export interface ComposerVoice {
	glossary?: string;
}

/** On iOS, the native call holds the microphone until hang-up. */
export function composerVoiceDuringCall(live: boolean): false | undefined {
	return live ? false : undefined;
}

// Resolve the `voice` prop against one host capability. The control is enabled
// unless a caller explicitly opts out with `voice={false}`, or the host cannot
// do it — on a phone the capture commands are not compiled in, so a desktop mic
// there is a button whose only outcome is an error (see hasNativeRecorder).
//
// The composer asks this once for the recorder and once for on-device dictation.
// The two are exclusive in practice — a host either records for an STT round
// trip or dictates on device — but they are asked separately, so a host that
// grew both would show both rather than silently pick one.
export function resolveComposerVoice(
	voice: ComposerVoice | false | undefined,
	hostCan: boolean,
): { glossary: string } | null {
	if (voice === false || !hostCan) return null;
	return { glossary: voice?.glossary ?? '' };
}

// Whether a composer on a dictating host opens on the hold bar (docs/15). Voice
// first, unless it already holds something to send: typed text or a staged
// image only go out through the keyboard row's Send.
export function opensInVoice(content: { text: string; images: number }): boolean {
	return !content.text.trim() && content.images === 0;
}

// The cleanup model the composer's voice input runs on: the default chat model
// at the chat's thinking level. Null when no default provider/model is
// configured (the mic then skips the polish pass and keeps the raw transcript).
export function cleanupModelFromSettings(
	s: Pick<Settings, 'defaultProviderId' | 'defaultModelId' | 'chatThinking'>,
): CleanupModel | null {
	return s.defaultProviderId && s.defaultModelId
		? {
				providerId: s.defaultProviderId as ProviderId,
				modelId: s.defaultModelId,
				reasoning: toReasoning(s.chatThinking),
			}
		: null;
}
