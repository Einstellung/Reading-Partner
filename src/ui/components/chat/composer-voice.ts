// The composer's voice input, the part that needs no React: whether a surface
// gets on-device dictation and carries a glossary (Composer.tsx).

// Optional enrichment for the composer's built-in voice input. Voice input is
// on by default where supported; this only adds context. `glossary` carries
// the current surface's proper names (book title + outline, article title).
export interface ComposerVoice {
	glossary?: string;
}

// Resolve the `voice` prop against whether this host dictates on device.
// Disabled when a caller explicitly opts out with `voice={false}` or when the
// host has no on-device dictation (`hasOnDeviceDictation`).
export function resolveComposerVoice(
	voice: ComposerVoice | false | undefined,
	hostCan: boolean,
): { glossary: string } | null {
	if (voice === false || !hostCan) return null;
	return { glossary: voice?.glossary ?? '' };
}
