// The composer's voice input, the part that needs no React: whether a surface
// gets on-device dictation (Composer.tsx).

// Optional enrichment for the composer's built-in voice input. Voice input is
// on by default where supported; this only adds context. `glossary` carries the
// current surface's proper names (book title + outline, article title): the
// recognizer takes the terms as hot words.
export interface ComposerVoice {
	glossary?: string;
}

/** On iOS and macOS 26+, the native call holds the microphone until hang-up. */
export function composerVoiceDuringCall(live: boolean): false | undefined {
	return live ? false : undefined;
}

// Resolve the `voice` prop against one host control. The control is enabled
// unless a caller explicitly opts out with `voice={false}`, or the host cannot
// dictate — on unsupported platforms the command rejects cleanly and no control
// is shown (see dictationControl).
export function resolveComposerVoice(
	voice: ComposerVoice | false | undefined,
	hostCan: boolean,
): { glossary: string } | null {
	if (voice === false || !hostCan) return null;
	return { glossary: voice?.glossary ?? '' };
}

// Whether a composer on a bar-dictating host (iOS) opens on the hold bar
// (docs/15). Voice first, unless it already holds something to send: typed text
// or a staged image only go out through the keyboard row's Send.
export function opensInVoice(content: { text: string; images: number }): boolean {
	return !content.text.trim() && content.images === 0;
}