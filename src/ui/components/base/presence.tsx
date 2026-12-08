// Not on screen means not reachable: helpers for floating bars and panels that
// stay in the DOM while hidden or fading back in.
import * as React from "react";

// Something parked out of view (a drawer slid off the edge, chrome faded away)
// stays in the DOM for its transition, and without `inert` it would still take
// a tap where it used to be and still take focus. Spread onto the element; React
// 18 has no `inert` prop of its own, so it goes through as the plain attribute.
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
