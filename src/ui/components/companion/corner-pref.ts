// Where the corner companion stands on this device's screen (docs/68).
//
// localStorage, like the shell sidebar's width and the reader's panel: a
// per-device view choice, read synchronously so the first frame is already the
// one the reader left. Not the settings file — the settings file syncs, and a
// corner dragged aside on the phone has not been dragged aside on the desk.
// Whether the companion is drawn at all is not stored here: that is the
// Companion experiment's switch in Settings.

import type { PrefStore } from "../base/pref-store";
import {
  CORNER_SPOT_DEFAULT,
  parseCornerSpot,
  serializeCornerSpot,
  type CornerSpot,
} from "./corner-drag";

// The stored key value keeps its historical "lumen" spelling so a reader's saved
// choice survives the rename of the identifiers.
// The same kind of choice and the same reason for the same storage: a corner
// dragged out of the way of the
// phone's Display sheet has not been dragged out of the way of anything on the
// desk (docs/68).
export const COMPANION_CORNER_SPOT_KEY = "shell.lumenCornerSpot";

export function readCompanionCornerSpot(store: PrefStore | null): CornerSpot {
  try {
    return parseCornerSpot(store?.getItem(COMPANION_CORNER_SPOT_KEY) ?? null);
  } catch {
    return CORNER_SPOT_DEFAULT;
  }
}

export function writeCompanionCornerSpot(store: PrefStore | null, spot: CornerSpot): void {
  try {
    store?.setItem(COMPANION_CORNER_SPOT_KEY, serializeCornerSpot(spot));
  } catch {
    // Full or disabled storage: the corner stays where it was put for this
    // session and comes back in the bottom right on the next one.
  }
}
