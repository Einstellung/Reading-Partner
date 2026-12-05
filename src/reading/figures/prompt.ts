// When a point would land better as a picture, and what to do about it — one
// block, one place.
//
// Written here rather than left to the figure catalog's own heading, because a
// rule about when to reach for a figure cannot live in two places without the
// halves drifting. buildFigureCatalog's heading is overridden below for that
// reason — it carries half this judgement.

import { DRAW_PICTURE_TOOL } from "../../pictures/tool";
import { RENDER_VISUAL_TOOL } from "../../visuals/tool";
import { buildFigureCatalog } from "./catalog";
import type { Figure } from "./types";

export interface VisualAidOptions {
  figures: Figure[];
  /** Whether the current turn holds draw_picture. */
  canDraw?: boolean;
  canRenderVisual?: boolean;
  canReadPages?: boolean;
  // When the catalog is capped, keep the figures nearest this 1-based page.
  currentPage?: number | null;
  max?: number;
  // The window was tight and the figure list was given up (the "figure-catalog"
  // rung of the reduction ladder). The rule itself is a few lines and stays:
  // dropping the judgement costs more than the list it was about.
  omitCatalog?: boolean;
}

const CATALOG_HEADING = "The figures in this document, which you have and the reader can see:";

export function buildVisualAidGuidance(opts: VisualAidOptions): string {
  const hasFigures = opts.figures.length > 0;
  const catalog =
    hasFigures && !opts.omitCatalog
      ? buildFigureCatalog(opts.figures, {
          max: opts.max,
          currentPage: opts.currentPage,
          heading: CATALOG_HEADING,
        })
      : "";

  const lines: string[] = [];
  if (catalog) lines.push(catalog, "");
  if (opts.canDraw && !opts.canRenderVisual) {
    lines.push(
      `If the reader asks you to draw a picture, call ${DRAW_PICTURE_TOOL} to make a new illustration, even when the book has a figure on that topic.`,
      "",
      "For other requests, when a point would land better as a picture, in this order:",
    );
  } else {
    lines.push("When a point would land better as a picture, in this order:");
  }

  if (hasFigures && catalog) {
    lines.push(
      "1. If a figure listed above already shows it, cite it as [fig:N] and explain",
      "   that figure. It is the book's own picture, it costs nothing, and it is",
      "   what the reader meets again on the page.",
    );
  } else if (hasFigures) {
    lines.push(
      "1. This document has figures, but the list of them did not fit this turn.",
      "   Read the page you are discussing to find one, and cite it as [fig:N].",
    );
  } else {
    lines.push("1. This document has no figure index, so there is no figure to cite.");
  }

  if (opts.canRenderVisual) {
    lines.push(`2. Call ${RENDER_VISUAL_TOOL} when coordinates, scales, or state changes matter.`);
    if (opts.canReadPages) lines.push("   Call read_pages to get source references even when the pages are already in the prompt.");
    if (opts.canDraw) lines.push(`3. Call ${DRAW_PICTURE_TOOL} for a scene or a metaphor that would help.`);
    lines.push("If words are enough, describe it in words.");
  } else {
    lines.push(opts.canDraw
      ? `2. Otherwise, call ${DRAW_PICTURE_TOOL} if a new illustration would help the reader. If words are enough, use words.`
      : "2. Otherwise, describe it in words. You cannot draw in this conversation.");
  }
  return lines.join("\n");
}
