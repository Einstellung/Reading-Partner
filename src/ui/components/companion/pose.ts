// The poses Lumen takes while it thinks or works (docs/companion/66 "姿势"),
// after the way Meta Muse's mascot does it: the whole figure is swapped for a
// drawn picture of it at work, crossfaded in over the live body and out again,
// rather than a prop brought out beside a body that stays.
//
// Three pictures: thinking with a paw under its cheek, typing at a laptop while
// a tool runs, and holding an open book while the tool reads material. Resting,
// listening and speaking stay the live body with its own eyes and mouth. One
// pose is not a picture of its own: narrating a book is the reading picture
// with a live mouth laid where its painted smile was (the narrating mouth below).
//
// Where each picture stands is measured off the picture, the way case-box.ts
// measures the case: the round body in each one is laid exactly over the live
// body's, so the swap neither moves Lumen nor changes its size. Feet, arms, the
// laptop and the book reach past the live body's box, and are meant to.
//
// Arithmetic and no React, so the mapping, the hold and the boxes are worth a test.

import type { CompanionAct } from "./companion-motion";

export type Pose = "think" | "type" | "read" | "narrate";

/** The drawn pictures. Narrating has none of its own: it holds the book. */
export type Picture = Exclude<Pose, "narrate">;

/** The picture each pose shows. */
export const POSE_PICTURE: Record<Pose, Picture> = {
  think: "think",
  type: "type",
  read: "read",
  narrate: "read",
};

/**
 * Whether a picture is on screen under `pose`. The reading picture stays put
 * from reading into narrating and back, so that switch fades the mouth alone
 * and never crossfades the body into a copy of itself (two half-faded copies
 * of one opaque picture let the page show through).
 */
export function pictureShown(picture: Picture, pose: Pose | null): boolean {
  return pose !== null && POSE_PICTURE[pose] === picture;
}

/** What a stretch of work looks like: at the keyboard, or in a book. */
export type WorkKind = "type" | "read";

/**
 * The tools that read the material itself — a book's pages or chapter, a
 * paper, a web article, a supplement's pages. Lumen holds a book while one of
 * these runs. Every other tool, looking things up included (search_book,
 * search_paper, web_search and the like), is work at the laptop. One list,
 * here: the voice front's own tools and the background run's both come
 * through `workKindOf`.
 */
export const READING_TOOLS: ReadonlySet<string> = new Set([
  "read_pages",
  "read_page",
  "read_chapter",
  "read_paper",
  "read_supplement",
]);

export function workKindOf(tool: string | null | undefined): WorkKind {
  return tool && READING_TOOLS.has(tool) ? "read" : "type";
}

/**
 * The picture an act is drawn as, or null for the live body. `narrating` is
 * the call reading a book aloud (docs/reading/688): speaking then holds the
 * book instead of going back to the live body.
 */
export function poseFor(act: CompanionAct, work: WorkKind, narrating = false): Pose | null {
  switch (act) {
    case "think":
      return "think";
    case "check":
      return work;
    case "speak":
      return narrating ? "narrate" : null;
    default:
      return null;
  }
}

/** How long a picture takes to come in, and to go. */
export const POSE_IN_MS = 300;
export const POSE_OUT_MS = 250;
/** Under reduced motion: a short change of opacity and nothing else. */
export const POSE_REDUCED_MS = 120;

/**
 * The same three numbers as classes, for a pose and for the live figure alike:
 * a transition on a class change, so nothing runs between swaps. Written out
 * whole so Tailwind finds them; the test holds them to the numbers above.
 */
export const POSE_FADE_IN = "opacity-100 ease-out duration-300 motion-reduce:duration-120";
export const POSE_FADE_OUT = "opacity-0 duration-250 motion-reduce:duration-120";

/**
 * How long a pose outlasts a gap in the work it stands for. Between two tools
 * the model takes its next step, a second or so of thinking, and a call can
 * fall back to listening for a moment (the background run done, the front not
 * yet talking); without this the figure would go to thinking, or back to the
 * live body, and return once per gap. Speaking and going idle end a pose at once.
 */
export const POSE_LINGER_MS = 1500;

export interface PoseHold {
  pose: Pose | null;
  /** Until when the pose stands through a gap. */
  until: number;
}

export const NO_POSE: PoseHold = { pose: null, until: 0 };

/**
 * Whether the pose on screen stands over what the act asks for: through
 * listening, and a working or narrating pose through thinking. Never through
 * speaking or going idle.
 */
function heldOver(shown: Pose | null, wanted: Pose | null, act: CompanionAct): boolean {
  if (!shown || act === "speak" || act === "rest") return false;
  if (wanted === null) return true;
  return wanted === "think" && shown !== "think";
}

/**
 * One step of what is shown. A pose held over a gap stays until its hold runs
 * out; otherwise the wanted pose is shown at once with its hold renewed, or the
 * live body.
 */
export function holdPose(
  state: PoseHold,
  act: CompanionAct,
  work: WorkKind,
  now: number,
  narrating = false,
): PoseHold {
  const wanted = poseFor(act, work, narrating);
  if (heldOver(state.pose, wanted, act) && now < state.until) return state;
  return wanted ? { pose: wanted, until: now + POSE_LINGER_MS } : NO_POSE;
}

/** When a held pose would end by itself, for one timer; null when nothing is held over. */
export function poseEndsAt(
  state: PoseHold,
  act: CompanionAct,
  work: WorkKind,
  narrating = false,
): number | null {
  return heldOver(state.pose, poseFor(act, work, narrating), act) ? state.until : null;
}

// --- registration ---------------------------------------------------------

/** The live body raster's round body, in its own 512 px (companion-body.webp). */
export const LIVE_BODY_RASTER_PX = 512;
export const LIVE_BODY_CIRCLE = { cx: 256.0, cy: 329.3, r: 158.6 } as const;

/** The generations are 1254 px squares. */
export const POSE_SOURCE_PX = 1254;

interface Circle {
  cx: number;
  cy: number;
  r: number;
}
interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Each picture's round body (a circle fitted to the sides of the glowing mass,
 * leaving out the tuft, arms, feet and props), and the part of the picture the
 * shipped raster keeps, both in the generation's own pixels.
 */
export const POSE_SOURCE: Record<Picture, { body: Circle; crop: Crop }> = {
  think: { body: { cx: 579.5, cy: 779.2, r: 344.5 }, crop: { left: 226, top: 30, right: 1039, bottom: 1097 } },
  type: { body: { cx: 633.9, cy: 764.1, r: 327.6 }, crop: { left: 155, top: 176, right: 966, bottom: 1111 } },
  read: { body: { cx: 632.2, cy: 767.4, r: 327.2 }, crop: { left: 300, top: 198, right: 964, bottom: 1073 } },
};

export interface PoseRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The picture's box, as fractions of the box the companion is drawn in (the
 * live body raster fills that box), so its body lands on the live body.
 */
export function poseRect(picture: Picture): PoseRect {
  const { body, crop } = POSE_SOURCE[picture];
  const live = LIVE_BODY_CIRCLE;
  // One generation pixel, in fractions of the figure's box.
  const unit = live.r / LIVE_BODY_RASTER_PX / body.r;
  return {
    left: live.cx / LIVE_BODY_RASTER_PX - (body.cx - crop.left) * unit,
    top: live.cy / LIVE_BODY_RASTER_PX - (body.cy - crop.top) * unit,
    width: (crop.right - crop.left + 1) * unit,
    height: (crop.bottom - crop.top + 1) * unit,
  };
}

// --- the narrating mouth ----------------------------------------------------

/**
 * Where the reading picture's painted smile was, measured off
 * lumen-pose-read-cut.png in that picture's body radii from its body centre
 * (POSE_SOURCE.read.body), so it scales with the body. The smile is painted
 * out of companion-pose-narrate.webp, which fades in over it as the live
 * opening does.
 */
export const NARRATE_MOUTH = {
  /** Centre, right of the body centre: the face is turned a little. */
  dx: 0.062,
  /** The two ends of the stroke's centre line, below the body centre. */
  dy: 0.1,
  /** Half the distance between those two ends. */
  halfWidth: 0.0859,
  /** How far the middle of the centre line sags below the ends. */
  sag: 0.0294,
  stroke: 0.0208,
  /**
   * The round mouth fully open, half its width and half its height: the live
   * face's opening in shape (FACE.mouthOpenRy over FACE.mouthOpenRx), but a
   * quarter wider against the smile than the live face's, because this face's
   * smile is small under big eyes and the live proportion opened it to a dot
   * that read as a nose.
   */
  openRx: 0.0625,
  openRy: 0.0815,
} as const;

/**
 * The opening's ink. The closed mouth is the painted smile itself; the opening
 * is a hole and not more line: deeper than the painted stroke (#1739c8 at its
 * darkest) at its top, where the upper lip shades it, and lighter toward the chin.
 */
export const NARRATE_INK = { openTop: "#13298f", openBottom: "#2c47c4" } as const;

export interface MouthShape {
  cx: number;
  /** The height of the smile's two ends. */
  y: number;
  half: number;
  /** The quadratic's control point below the ends: twice the sag. */
  depth: number;
  stroke: number;
  openRx: number;
  openRy: number;
  /** The height the opening grows from, and where its centre sits below that, in its own half-heights. */
  openY: number;
  openDrop: number;
}

/** The narrating mouth in fractions of the figure's box, the box the live face's SVG fills. */
export function narrateMouth(): MouthShape {
  const { body, crop } = POSE_SOURCE.read;
  const rect = poseRect("read");
  const unit = rect.width / (crop.right - crop.left + 1);
  const r = body.r * unit;
  const m = NARRATE_MOUTH;
  return {
    cx: rect.left + (body.cx - crop.left) * unit + m.dx * r,
    y: rect.top + (body.cy - crop.top) * unit + m.dy * r,
    half: m.halfWidth * r,
    depth: 2 * m.sag * r,
    stroke: m.stroke * r,
    openRx: m.openRx * r,
    openRy: m.openRy * r,
    // Hung from the middle of the smile and not from its ends: an opening
    // centred on the ends' height reaches up between the eyes and reads as a nose.
    openY: rect.top + (body.cy - crop.top) * unit + (m.dy + m.sag) * r,
    openDrop: 0.8,
  };
}

/**
 * The part of the mouthless picture laid over the reading picture, as an
 * ellipse in percentages of the picture's box: the skin where the smile was.
 * Everywhere else the two pictures are the same paint, and two opaque layers
 * of it would thicken the soft edge of the figure. Twice the smile's width
 * and six sags tall; the mask is solid to 70% of that and feathers out.
 */
export function narratePatch(): { x: number; y: number; rx: number; ry: number } {
  const { body, crop } = POSE_SOURCE.read;
  const w = crop.right - crop.left + 1;
  const h = crop.bottom - crop.top + 1;
  const m = NARRATE_MOUTH;
  const cx = body.cx + m.dx * body.r;
  const cy = body.cy + (m.dy + m.sag / 2) * body.r;
  return {
    x: ((cx - crop.left) / w) * 100,
    y: ((cy - crop.top) / h) * 100,
    rx: ((2 * m.halfWidth * body.r) / w) * 100,
    ry: ((6 * m.sag * body.r) / h) * 100,
  };
}

/**
 * From the smile to the round opening, on how open the mouth is this frame
 * (companion-motion.ts mouthOpenness). The barely-open mouth the tail of a
 * word holds is still the smile, so between words it closes to the painted
 * mouth and a syllable opens it.
 */
export const NARRATE_OPEN_FROM = 0.18;
export const NARRATE_OPEN_FULL = 0.4;

export function narrateMouthMix(open: number): number {
  if (!(open > NARRATE_OPEN_FROM)) return 0;
  if (open >= NARRATE_OPEN_FULL) return 1;
  const t = (open - NARRATE_OPEN_FROM) / (NARRATE_OPEN_FULL - NARRATE_OPEN_FROM);
  return t * t * (3 - 2 * t);
}

// --- pose motion -----------------------------------------------------------

/** Per-frame transform and light motion for a drawn pose, keeping every pose alive. */
export interface PoseMotion {
  scaleX: number;
  scaleY: number;
  /** Fractions of the figure's own box. */
  shiftX: number;
  shiftY: number;
  tiltDeg: number;
  glow: number;
  poolOpacity: number;
  poolScaleX: number;
}

/**
 * Organic per-pose motion (breathing, pondering tilt, typing rhythm, reading
 * sway, and narrating speech bounce). Pure math in wall-clock time so a frame
 * loop writes CSS custom properties with zero React re-renders.
 */
export function poseMotion(
  pose: Pose,
  tMs: number,
  level = 0,
  bounceY = 1,
  reduced = false,
): PoseMotion {
  const t = Number.isFinite(tMs) ? tMs : 0;
  const lvl = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  const damp = reduced ? 0.1 : 1;
  const wave = (periodMs: number) => Math.sin((2 * Math.PI * t) / periodMs);
  const swell = (periodMs: number) => (1 - Math.cos((2 * Math.PI * t) / periodMs)) / 2;

  switch (pose) {
    case "think": {
      const breath = swell(3834.5);
      const tilt = wave(5234.5);
      const bob = wave(3834.5);
      const squash = (breath - 0.5) * 0.032 * damp;
      const glow = Math.min(1, 0.42 + breath * 0.14 * damp);
      return {
        scaleX: 1 + squash,
        scaleY: 1 - squash,
        shiftX: wave(6434.5) * 0.008 * damp,
        shiftY: -bob * 0.01 * damp,
        tiltDeg: tilt * 2.1 * damp,
        glow,
        poolOpacity: 0.3 + glow * 0.42,
        poolScaleX: 1 + breath * 0.04 * damp,
      };
    }
    case "type": {
      const breath = swell(3434.5);
      const tap = wave(410) * 0.55 + wave(670) * 0.45;
      const keyTilt = wave(1650) * 0.7 + wave(790) * 0.3;
      const squash = ((breath - 0.5) * 0.022 + tap * 0.014) * damp;
      const glow = Math.min(1, 0.44 + breath * 0.1 * damp + Math.abs(tap) * 0.06 * damp);
      return {
        scaleX: 1 + squash,
        scaleY: 1 - squash,
        shiftX: wave(2900) * 0.006 * damp,
        shiftY: (Math.abs(tap) * 0.009 - breath * 0.006) * damp,
        tiltDeg: keyTilt * 1.5 * damp,
        glow,
        poolOpacity: 0.3 + glow * 0.42,
        poolScaleX: 1 + (breath * 0.035 + Math.abs(tap) * 0.02) * damp,
      };
    }
    case "read": {
      const breath = swell(4134.5);
      const scan = wave(5834.5);
      const bob = wave(4134.5);
      const squash = (breath - 0.5) * 0.028 * damp;
      const glow = Math.min(1, 0.4 + breath * 0.1 * damp);
      return {
        scaleX: 1 + squash,
        scaleY: 1 - squash,
        shiftX: scan * 0.006 * damp,
        shiftY: -bob * 0.007 * damp,
        tiltDeg: scan * 1.5 * damp,
        glow,
        poolOpacity: 0.3 + glow * 0.42,
        poolScaleX: 1 + breath * 0.03 * damp,
      };
    }
    case "narrate": {
      const breath = swell(3634.5);
      const sway = wave(4834.5);
      const voiceLift = lvl * 0.022 * damp;
      const squash = (breath - 0.5) * 0.024 * damp;
      const glow = Math.min(1, 0.46 + lvl * 0.34 + breath * 0.08 * damp);
      return {
        scaleX: 1 + squash + voiceLift * 0.5,
        scaleY: (1 - squash + voiceLift) * (reduced ? 1 : bounceY),
        shiftX: sway * 0.007 * damp,
        shiftY: (-breath * 0.008 - lvl * 0.006) * damp,
        tiltDeg: (sway * 1.8 + lvl * 0.9) * damp,
        glow,
        poolOpacity: 0.3 + glow * 0.42,
        poolScaleX: 1 + breath * 0.03 * damp + lvl * 0.05,
      };
    }
  }
}
