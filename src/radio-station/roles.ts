import type { RadioRole, VoiceProfile } from "./types";

export interface NarratorRoleOptions {
  id?: string;
  voice?: Partial<VoiceProfile>;
}

export interface BroadcasterRoleOptions {
  id?: string;
  voice?: Partial<VoiceProfile>;
  onUtterance?: RadioRole["onUtterance"];
}

/** Straight-through text narrator (e.g. verbatim EPUB aloud playback). */
export function createNarratorRole(options: NarratorRoleOptions = {}): RadioRole {
  return {
    id: options.id ?? "narrator",
    kind: "narrator",
    allowsCallIn: false,
    voice: { rate: 1, ...options.voice },
  };
}

/** Structured host role that supports call-in interruptions and resumption. */
export function createBroadcasterRole(
  options: BroadcasterRoleOptions = {},
): RadioRole {
  return {
    id: options.id ?? "broadcaster",
    kind: "broadcaster",
    allowsCallIn: true,
    voice: { rate: 1, ...options.voice },
    onUtterance: options.onUtterance,
  };
}
