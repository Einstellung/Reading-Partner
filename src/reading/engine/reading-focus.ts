import type { ReaderSelection } from "../../platform/app/reader-contract";
import type { Box } from "./top-passage";

export function intersectBoxes(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const top = Math.max(a.top, b.top);
  const bottom = Math.min(a.bottom, b.bottom);
  return left < right && top < bottom ? { left, right, top, bottom } : null;
}

export function readingViewport(element: HTMLElement): Box | null {
  const win = element.ownerDocument.defaultView;
  if (!win || !element.isConnected || win.getComputedStyle(element).visibility !== "visible") return null;
  return intersectBoxes(element.getBoundingClientRect(), {
    left: 0,
    top: 0,
    right: win.innerWidth,
    bottom: win.innerHeight,
  });
}

export function selectedOnScreen(selection: ReaderSelection | null, view: Box): string {
  if (!selection?.text) return "";
  const intersects = selection.rects.some(({ left, top, width, height }) =>
    intersectBoxes({ left, top, right: left + width, bottom: top + height }, view),
  );
  return intersects ? selection.text : "";
}
