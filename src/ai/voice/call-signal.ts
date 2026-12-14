// Whether a native call is starting or up, as the hold-to-talk bar sees it.
//
// Backed by the unified device voice arbiter (docs/companion/1036,
// docs/pitfall/1019) so hold-to-talk bars and native calls share one source of
// truth for channel ownership.

import { resetVoiceArbiter, voiceArbiter } from "../../voice/arbiter";

/** A call is about to start. Returns the undo, which is safe to call twice. */
export function holdNativeCall(): () => void {
  return voiceArbiter.holdCall();
}

export function nativeCallHeld(): boolean {
  return voiceArbiter.isCallHeld();
}

/**
 * Whether a hold bar going away sends `release_microphone`: only one that was
 * held, since a bar never held has nothing standing, and never while a call
 * holds the microphone — the call is ended by `stop_conversation` alone.
 */
export function releasesOnUnmount(held: boolean): boolean {
  return held && !voiceArbiter.isCallHeld();
}

/** Test seam: the module is a singleton, and a test that starts a call without stopping it would hold it for every file after. */
export function resetNativeCall(): void {
  resetVoiceArbiter();
}
