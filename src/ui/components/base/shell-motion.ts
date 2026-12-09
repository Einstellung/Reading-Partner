// Collapsing and expanding the shell sidebar as one motion (docs/ui/1030).
//
// The column changes width in one step (shell-sidebar.ts carries no width
// transition), so the sheet beside it and everything centred on it is laid out
// once, at its new size. The motion is the sheet carried, as one rigid card,
// from where its left edge was to where it is now, and Lumen (centred over the
// column) carried from the old centre to the new one, all by transforms:
//
// - expanding, the sheet is narrower and starts to the left of its place: its
//   new box is drawn under it as a bare sheet (colour, corners, shadow), so the
//   strip it has not reached yet reads as sheet rather than as a gap;
// - collapsing, the sheet is wider and starts to the right of its place, its
//   right end past the window: the ground is drawn back over everything right
//   of and around its new box, so its right edge and corners stay where they
//   were; and a copy of the labelled column stands under it, so the labels are
//   covered by the sheet rather than cut off the moment the column narrows.
//
// The sidebar's edge property is published in the same task (sidebar-edge.ts),
// so what reads it is measured at its new place before anything paints.
import { flushSync } from "react-dom";

import { canAnimate, flipMove, motionTiming, rect, reducesMotion, settled, whenSteady, type Box } from "./flip";
import { publishSidebarEdge } from "./sidebar-edge";

export const SHELL_SHEET_ATTRIBUTE = "data-shell-sheet";
export const SHELL_FLIP_ATTRIBUTE = "data-shell-flip";
const SIDEBAR_SELECTOR = "#shell-sidebar";

let running: (() => void) | null = null;

export function toggleShellSidebar(commit: () => void, win: Window | null = globalThis.window ?? null): void {
  running?.();
  const doc = win?.document;
  const sheet = doc?.querySelector<HTMLElement>(`[${SHELL_SHEET_ATTRIBUTE}]`);
  const nav = doc?.querySelector<HTMLElement>(SIDEBAR_SELECTOR);
  const stage = sheet?.parentElement;
  if (!doc || !sheet || !nav || !stage || reducesMotion(win) || !canAnimate(sheet)) {
    commit();
    return;
  }

  const timing = motionTiming("--duration-base", "--spring-soft-curve", doc);
  const stageBox = rect(stage);
  const sheetBefore = rect(sheet);
  const navBefore = rect(nav);
  const navCopy = nav.cloneNode(true) as HTMLElement;

  const targets = [sheet, ...doc.querySelectorAll<HTMLElement>(`[${SHELL_FLIP_ATTRIBUTE}]`)];
  const { animations, after } = flipMove(
    targets,
    () => {
      flushSync(commit);
      publishSidebarEdge();
    },
    timing,
    true,
  );
  const sheetAfter = after[0];
  const extras: HTMLElement[] = [];
  const style = doc.defaultView!.getComputedStyle(sheet);

  if (sheetAfter.left > sheetBefore.left) {
    // Expanding: the bare sheet at its new box, under the card.
    const backdrop = doc.createElement("div");
    place(backdrop, sheetAfter, stageBox);
    Object.assign(backdrop.style, {
      background: style.backgroundColor,
      borderRadius: style.borderTopLeftRadius,
      boxShadow: style.boxShadow,
    });
    sheet.before(backdrop);
    extras.push(backdrop);
  } else if (sheetAfter.left < sheetBefore.left) {
    // Collapsing: the labelled column under the card, and the ground over the
    // card's right end.
    navCopy.removeAttribute("id");
    for (const named of navCopy.querySelectorAll("[id]")) named.removeAttribute("id");
    place(navCopy, navBefore, stageBox);
    navCopy.style.margin = "0";
    sheet.before(navCopy);
    extras.push(navCopy);

    const ground = doc.defaultView!.getComputedStyle(stage.parentElement ?? stage).backgroundColor;
    const mask = doc.createElement("div");
    place(mask, sheetAfter, stageBox);
    Object.assign(mask.style, {
      borderRadius: style.borderTopLeftRadius,
      boxShadow: `0 0 0 100vmax ${ground}`,
      // Only right of the old left edge: the column and its icons stay seen.
      clipPath: `inset(-100vmax -100vmax -100vmax ${sheetBefore.left - sheetAfter.left}px)`,
    });
    sheet.after(mask);
    extras.push(mask);
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (running === finish) running = null;
    for (const a of animations) a.cancel();
    for (const el of extras) el.remove();
  };
  running = finish;
  // Held at the first keyframe until the step's own frames (the new layout,
  // the copies' first raster) are over.
  whenSteady(win!, () => {
    if (done) return;
    for (const a of animations) a.play();
    void settled(animations).then(finish);
  });
}

function place(el: HTMLElement, box: Box, stageBox: Box): void {
  el.setAttribute("aria-hidden", "true");
  el.inert = true;
  Object.assign(el.style, {
    position: "absolute",
    left: `${box.left - stageBox.left}px`,
    top: `${box.top - stageBox.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    pointerEvents: "none",
  });
}
