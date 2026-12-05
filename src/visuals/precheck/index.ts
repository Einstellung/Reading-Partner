// Owned by the precheck job (docs/reading/1007 写图和预检). Stub until it lands.

import type { Precheck } from "../contract";

/** The precheck on this device. */
export function livePrecheck(): Precheck {
  return async () => {
    throw new Error("visuals/precheck not implemented yet");
  };
}
