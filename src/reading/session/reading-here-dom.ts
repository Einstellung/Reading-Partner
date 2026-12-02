// The on-screen half of "reading here" (reading-here.ts): the paragraph at the
// top of what the reader has on screen, and where on screen it is, for the
// flight into the lesson.
//
// The reader's view answers it (ViewInstance.topPassage): the EPUB sheets
// read it off their own trees, the PDF off PDFium's text geometry. The page
// DOM a shell can query from outside does not say which column a sheet shows,
// so it is not read here (docs/pitfall/732). When the view has no answer the
// caller falls back to the page's extracted text (pageTextPassage), and the
// flight starts from the top of the reading pane.

import type { ScreenPassage, TopPassage } from "../../platform/app/reader-contract";
import { foldSpace } from "./reading-here";

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CapturedPassage {
  text: string;
  // The 0-based page the paragraph is on, which can be the one below the page
  // the top bar names when the paragraph at the top starts on the next sheet.
  pageIndex: number;
  // Where the paragraph is on screen, cut to the view, in window coordinates.
  rect: Rect;
}

/**
 * The paragraph at the top of the view, or null when the view has none.
 * `topInset` is what covers the top of the window (a top bar over the page).
 */
export async function capturePassage(
  topPassage: TopPassage | null | undefined,
  topInset = 0,
): Promise<CapturedPassage | null> {
  if (!topPassage) return null;
  let found: ScreenPassage | null = null;
  try {
    found = await topPassage({ topInset });
  } catch (e) {
    console.warn("reading here: the view could not read the top of the page", e);
    return null;
  }
  if (!found) return null;
  const text = foldSpace(found.text);
  if (!text || found.rect.width <= 0 || found.rect.height <= 0) return null;
  return { text, pageIndex: found.pageIndex, rect: found.rect };
}

/** Where a passage with no box of its own starts its flight: the top band of the pane. */
export function paneTopRect(pane: Element | null, topInset = 0): Rect {
  const r = pane?.getBoundingClientRect();
  const left = r ? r.left : 0;
  const width = r ? r.width : window.innerWidth;
  const top = (r ? r.top : 0) + topInset + 24;
  return { left: left + width * 0.15, top, width: width * 0.7, height: 96 };
}
