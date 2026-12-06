// The laptop the companion works at while a tool runs, after the way Meta Muse's
// mascot does it: whatever the tool, the same pose at a small laptop, faded in
// in about 0.3 s and put away in about 0.25 s, the eyes on the screen the whole
// time.
//
// Where it stands is measured off the generation it was cut from
// (`docs/assets/lumen/lumen-with-laptop.png`), the way case-box.ts measures
// the case. That picture has the laptop at the body's lower left; the raster is
// mirrored so it stands at the lower right, because the lower left is where the
// case stands. Mirroring also turns its lit rim toward the body, which is the
// side the light comes from.
//
// Arithmetic and no React, so the timing and the box are worth a test.

import { BODY_INK_PX, BODY_RASTER_PX, type CaseRect } from "./case-box";

/** The generation, in its own pixels: the round body without its tuft, and the laptop. */
export const LAPTOP_SOURCE_BODY_PX = { left: 374, right: 1081, top: 412, bottom: 1101 } as const;
export const LAPTOP_SOURCE_PX = { left: 142, right: 581, top: 805, bottom: 1141 } as const;

function span(box: { left: number; right: number; top: number; bottom: number }) {
  return { w: box.right - box.left + 1, h: box.bottom - box.top + 1 };
}

const SRC_BODY = span(LAPTOP_SOURCE_BODY_PX);
const SRC_LAPTOP = span(LAPTOP_SOURCE_PX);
const INK = span(BODY_INK_PX);

/**
 * The laptop against the body, as the generation has it, already mirrored:
 * about three fifths of the body's width, its near edge three tenths of the
 * body's width in from the body's right edge, so the base sits in front of the
 * body's lower right; and its feet a little below the body's, because it is
 * nearer the viewer.
 */
export const LAPTOP_OF_BODY = {
  width: SRC_LAPTOP.w / SRC_BODY.w,
  /** The laptop's left edge, from the body's right edge, in body widths. */
  leftFromBodyRight: (LAPTOP_SOURCE_PX.right - LAPTOP_SOURCE_BODY_PX.left) / SRC_BODY.w,
  /** How far the laptop's feet are below the body's, in body heights. */
  bottomBelowBodyBottom: (LAPTOP_SOURCE_PX.bottom - LAPTOP_SOURCE_BODY_PX.bottom) / SRC_BODY.h,
} as const;

export const LAPTOP_ASPECT = SRC_LAPTOP.w / SRC_LAPTOP.h;

/** The laptop's box, as fractions of the box the companion is drawn in. */
export function laptopRect(): CaseRect {
  const width = (LAPTOP_OF_BODY.width * INK.w) / BODY_RASTER_PX;
  const height = width / LAPTOP_ASPECT;
  const left = (BODY_INK_PX.right + 1 - LAPTOP_OF_BODY.leftFromBodyRight * INK.w) / BODY_RASTER_PX;
  const bottom =
    (BODY_RASTER_PX - (BODY_INK_PX.bottom + LAPTOP_OF_BODY.bottomBelowBodyBottom * INK.h)) /
    BODY_RASTER_PX;
  return { left, bottom, width, height };
}

/** How long it takes to come out, and to go away. */
export const LAPTOP_IN_MS = 300;
export const LAPTOP_OUT_MS = 250;

/**
 * One step of the laptop's progress, 0 put away and 1 standing there. Linear:
 * the easing is in what the progress is drawn as, below, so a laptop sent away
 * halfway out turns round from where it is instead of jumping.
 */
export function stepLaptop(progress: number, target: 0 | 1, dtMs: number): number {
  const p = clamp01(progress);
  if (!Number.isFinite(dtMs) || dtMs <= 0) return p;
  if (target === 1) return Math.min(1, p + dtMs / LAPTOP_IN_MS);
  return Math.max(0, p - dtMs / LAPTOP_OUT_MS);
}

/** How far below its place it starts, as a fraction of its own height. */
export const LAPTOP_RISE = 0.1;
/** How small it starts, about its own feet. */
export const LAPTOP_START_SCALE = 0.94;
/** Opaque once this much of the way out, so it lands solid rather than ghosted. */
export const LAPTOP_OPAQUE_AT = 0.6;

export interface LaptopPose {
  opacity: number;
  /** Downward, in fractions of its own height. */
  rise: number;
  scale: number;
}

/**
 * What a progress looks like. The rise and the scale are an ease-out cubic of
 * it: coming out that is a quick rise that settles, and going away, run
 * backwards, a slow start that drops — the same path both ways, never past its
 * place, so nothing bounces.
 */
export function laptopPose(progress: number, reduced: boolean = false): LaptopPose {
  const p = clamp01(progress);
  const settled = 1 - Math.pow(1 - p, 3);
  return {
    opacity: clamp01(p / LAPTOP_OPAQUE_AT),
    rise: reduced ? 0 : (1 - settled) * LAPTOP_RISE,
    scale: reduced ? 1 : LAPTOP_START_SCALE + (1 - LAPTOP_START_SCALE) * settled,
  };
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}
