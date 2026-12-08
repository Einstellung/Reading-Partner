// Leaving the way it came. Every in-page thing that comes and goes — a panel,
// the reader's chrome, a card, the companion — mounts through <Presence>, which
// stamps data-state="open" | "closed" on its one child and keeps it mounted
// until the closing animation has finished. It is Radix's own Presence (the
// mechanism behind every Dialog and Popover exit in ui/), so in-page exits and
// overlay exits are timed by one machine.
//
// The child must take a ref and must not set data-state itself. Pair it with a
// PRESENCE_MOTION preset (or OVERLAY_MOTION for a box that floats); a child with
// no exit animation simply unmounts at once, as before.
import * as React from "react";
import { Presence as RadixPresence } from "radix-ui/internal";

export type PresenceState = "open" | "closed";

export function presenceState(present: boolean): PresenceState {
  return present ? "open" : "closed";
}

export function Presence({
  present,
  children,
}: {
  present: boolean;
  children: React.ReactElement<{ "data-state"?: PresenceState }>;
}) {
  return (
    <RadixPresence.Presence present={present}>
      {React.cloneElement(children, { "data-state": presenceState(present) })}
    </RadixPresence.Presence>
  );
}

// Enter on the app's spring, leave on the exit curve: a dismissal gets out of
// the way rather than settling (the same split as ui/overlay.tsx).
const REDUCED = "motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none";

export const PRESENCE_MOTION = {
  // Opacity only: chrome over the page, and anything holding fixed children
  // (a transform would make them resolve against it, docs/pitfall/89).
  fade: `data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:overlay-enter data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:overlay-exit ${REDUCED}`,
  // A card or a small panel lifting into place and sinking away.
  float: `data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-96 data-[state=open]:slide-in-from-bottom-1 data-[state=open]:overlay-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-96 data-[state=closed]:slide-out-to-bottom-1 data-[state=closed]:overlay-exit ${REDUCED}`,
  // Bars pinned to an edge: in from it and back out to it.
  top: `data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2 data-[state=open]:sheet-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=closed]:overlay-exit ${REDUCED}`,
  bottom: `data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 data-[state=open]:sheet-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-2 data-[state=closed]:overlay-exit ${REDUCED}`,
  right: `data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-right-4 data-[state=open]:sheet-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-4 data-[state=closed]:overlay-exit ${REDUCED}`,
} as const;

export type PresenceMotion = keyof typeof PRESENCE_MOTION;

// Not on screen means not reachable: something parked out of view (a drawer
// slid off the edge, chrome faded away) stays in the DOM for its animation, and
// without this it would still take a tap where it used to be and still take
// focus. Spread onto the element; React 18 has no `inert` prop of its own, so
// it goes through as the plain attribute.
export function inertWhen(hidden: boolean): { inert?: "" } {
  return hidden ? { inert: "" } : {};
}

// How long after chrome is called up before its controls take a press. The tap
// that reveals a bar must not also land on the button that appears under the
// finger (the click that ends a tap is dispatched after the state it set off
// has already been drawn). Shorter than the reveal itself, longer than a tap.
export const REVEAL_ARM_MS = 220;

// Whether chrome that is `shown` may be pressed yet: false at once when it goes
// away, true REVEAL_ARM_MS after it comes back.
export function useArmedWhenShown(shown: boolean, delayMs = REVEAL_ARM_MS): boolean {
  const [armed, setArmed] = React.useState(shown);
  React.useEffect(() => {
    if (!shown) {
      setArmed(false);
      return;
    }
    const id = setTimeout(() => setArmed(true), delayMs);
    return () => clearTimeout(id);
  }, [shown, delayMs]);
  return shown && armed;
}
