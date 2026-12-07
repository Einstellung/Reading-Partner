// The poses Lumen takes while it thinks or works (docs/companion/66 "姿势"),
// after the way Meta Muse's mascot does it: the whole figure is swapped for a
// drawn picture of it at work, crossfaded in over the live body and out again,
// rather than a prop brought out beside a body that stays.
//
// Three pictures: thinking with a paw under its cheek, typing at a laptop while
// a tool runs, and holding an open book while the tool reads material. Resting,
// listening and speaking stay the live body with its own eyes and mouth.
//
// Where each picture stands is measured off the picture, the way case-box.ts
// measures the case: the round body in each one is laid exactly over the live
// body's, so the swap neither moves Lumen nor changes its size. Feet, arms, the
// laptop and the book reach past the live body's box, and are meant to.
//
// Arithmetic and no React, so the mapping, the hold and the boxes are worth a test.

import type { CompanionAct } from "./companion-motion";

export type Pose = "think" | "type" | "read";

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

/** The picture an act is drawn as, or null for the live body. */
export function poseFor(act: CompanionAct, work: WorkKind): Pose | null {
  switch (act) {
    case "think":
      return "think";
    case "check":
      return work;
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
 * listening, and a working pose through thinking. Never through speaking or
 * going idle.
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
export function holdPose(state: PoseHold, act: CompanionAct, work: WorkKind, now: number): PoseHold {
  const wanted = poseFor(act, work);
  if (heldOver(state.pose, wanted, act) && now < state.until) return state;
  return wanted ? { pose: wanted, until: now + POSE_LINGER_MS } : NO_POSE;
}

/** When a held pose would end by itself, for one timer; null when nothing is held over. */
export function poseEndsAt(state: PoseHold, act: CompanionAct, work: WorkKind): number | null {
  return heldOver(state.pose, poseFor(act, work), act) ? state.until : null;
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
export const POSE_SOURCE: Record<Pose, { body: Circle; crop: Crop }> = {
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
export function poseRect(pose: Pose): PoseRect {
  const { body, crop } = POSE_SOURCE[pose];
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
