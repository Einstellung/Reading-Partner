// The phone reader's page runs full-bleed behind the notch / Dynamic Island and
// the home indicator, as the iPad's does (App.tsx), so the strips the shell's
// p-safe left bare show the paper rather than the shell's ground. What is read
// or pressed — the column, the bars, the selection's handles, the popups, the
// lesson sheet — stands in this frame, which is where p-safe used to put it, so
// none of their geometry moved.

import type { CSSProperties } from "react";

export const SAFE_TOP = "env(safe-area-inset-top)";
export const SAFE_BOTTOM = "env(safe-area-inset-bottom)";
const SAFE_LEFT = "env(safe-area-inset-left)";
const SAFE_RIGHT = "env(safe-area-inset-right)";

/** The area inside the insets, for an `absolute` child of the full-bleed reader. */
export const SAFE_FRAME_STYLE: CSSProperties = {
  top: SAFE_TOP,
  right: SAFE_RIGHT,
  bottom: SAFE_BOTTOM,
  left: SAFE_LEFT,
};

/** The whole screen, for an `absolute` child of the safe frame that covers it (the lesson's scrim). */
export const BLEED_STYLE: CSSProperties = {
  top: `calc(-1 * ${SAFE_TOP})`,
  right: `calc(-1 * ${SAFE_RIGHT})`,
  bottom: `calc(-1 * ${SAFE_BOTTOM})`,
  left: `calc(-1 * ${SAFE_LEFT})`,
};
