// Whether a native call is starting or up, as the hold-to-talk bar sees it.
//
// The bar sends `release_microphone` when it goes away after a hold, and on the
// phone it goes away because a call started: the composer drops its bar the
// moment the call is live (composerVoiceDuringCall), so the release lands on
// the plugin right behind `start_conversation`. A plugin build that still ends
// a live call on that command hangs up the call it made room for
// (docs/pitfall/1019). The call's bridge (soul/voice/conversation.ts) holds this
// from before it invokes the start until its stop has answered, which covers
// the start, the call and the hang-up, and the bar asks it before it releases.
//
// A set of holds rather than a flag, so a call whose stop is still in flight
// and the next call's start cannot clear each other.

const holds = new Set<object>();

/** A call is about to start. Returns the undo, which is safe to call twice. */
export function holdNativeCall(): () => void {
  const token = {};
  holds.add(token);
  return () => {
    holds.delete(token);
  };
}

export function nativeCallHeld(): boolean {
  return holds.size > 0;
}

/**
 * Whether a hold bar going away sends `release_microphone`: only one that was
 * held, since a bar never held has nothing standing, and never while a call
 * holds the microphone — the call is ended by `stop_conversation` alone.
 */
export function releasesOnUnmount(held: boolean): boolean {
  return held && !nativeCallHeld();
}

/** Test seam: the module is a singleton, and a test that starts a call without stopping it would hold it for every file after. */
export function resetNativeCall(): void {
  holds.clear();
}
