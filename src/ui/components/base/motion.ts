// The motion vocabulary's one piece of arithmetic: where an item sits in a
// staggered entrance. The keyframes, the springs and the step between
// neighbours are tokens in styles.css (`animate-rise`, `--stagger-step`); a
// component only says which item this is.

import type { CSSProperties } from "react";

// Past this many items the rest arrive together with the last staggered one,
// so a long list is fully up within one spring plus STAGGER_CAP steps.
export const STAGGER_CAP = 10;

export function staggerIndex(index: number, cap: number = STAGGER_CAP): number {
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), Math.max(0, cap));
}

// Spread onto the element carrying `animate-rise`.
export function staggerStyle(index: number, cap: number = STAGGER_CAP): CSSProperties {
  return { "--i": staggerIndex(index, cap) } as CSSProperties;
}
