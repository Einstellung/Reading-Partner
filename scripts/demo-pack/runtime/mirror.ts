// Linked operation between the pack's frames: a click in one frame is described
// by what the control says (aria-label, title or text), and replayed in the
// others on the control that says the same thing. No app hooks: the app's DOM is
// read as any user would read it.

/** What a clicked control is called, as the other frames will look for it. */
export interface ClickSig {
  tag: string;
  label: string;
  /** Which of the visible controls with this tag and label was clicked. */
  index: number;
}

/** Controls a click can be replayed on. */
export const INTERACTIVE =
  'button,a[href],[role="button"],[role="tab"],[role="menuitem"],[role="option"],[role="link"],[role="switch"],[role="checkbox"],summary,label,input,select,textarea,[tabindex]:not([tabindex="-1"])';

/** A control's name: aria-label, else title, else its text, whitespace collapsed. */
export function labelOf(parts: { aria?: string | null; title?: string | null; text?: string | null }): string {
  for (const v of [parts.aria, parts.title, parts.text]) {
    const s = (v ?? "").replace(/\s+/g, " ").trim();
    if (s) return s.slice(0, 80);
  }
  return "";
}

/**
 * Which candidate to click for `sig`: among the candidates with the same tag
 * and label, the one at the clicked index, or the last one when this frame has
 * fewer. -1 when none matches.
 */
export function pickCandidate(sig: ClickSig, candidates: { tag: string; label: string }[]): number {
  const same: number[] = [];
  candidates.forEach((c, i) => {
    if (c.tag === sig.tag && c.label === sig.label) same.push(i);
  });
  if (same.length === 0) return -1;
  return same[Math.min(sig.index, same.length - 1)];
}

/** Scroll position as a share of the scrollable range, 0..1. */
export function scrollRatio(top: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight;
  if (range <= 0) return 0;
  return Math.min(1, Math.max(0, top / range));
}
