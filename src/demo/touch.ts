// Touch emulation for the demo (docs/platform/726, "设备预览"). A desktop
// browser answers every pointer media query as a mouse, so without this an
// iPad-sized frame still gets desktop hit areas and no navigation lock. With
// `?touch=1` the page is told it is on a touch-only device: the pointer is
// coarse, nothing hovers, and navigator.maxTouchPoints is non-zero.
//
// Both halves of the app read the pointer through media queries: script through
// matchMedia, CSS through the `coarse` and `can-hover` variants in styles.css,
// which compile to plain @media rules. Each query is rewritten before the
// browser evaluates it, every pointer/hover feature replaced by a feature whose
// answer is constant and equal to the touch device's. matchMedia gets the
// rewritten text; the CSS rules are rewritten in place through the CSSOM, so
// styles.css stays exactly as a release build ships it.

// What an iPad without a trackpad, or a phone, answers.
function touchAnswer(feature: string, value: string | undefined): boolean {
  if (feature === "pointer") return value === undefined || value === "coarse";
  // hover: `(hover)` in a boolean context means "can hover", which a finger cannot.
  return value === "none";
}

// Media Queries level 4 range syntax: the first always holds, the second never.
export const ALWAYS = "(width >= 0px)";
export const NEVER = "(width < 0px)";

const FEATURE = /\(\s*(?:any-)?(pointer|hover)\s*(?::\s*([a-z-]+)\s*)?\)/gi;

/** The query with each pointer/hover feature replaced by its touch-device answer. */
export function touchQuery(query: string): string {
  return query.replace(FEATURE, (_m, feature: string, value: string | undefined) =>
    touchAnswer(feature.toLowerCase(), value?.toLowerCase()) ? ALWAYS : NEVER,
  );
}

/** `?touch=1` on the page's own URL. */
export function wantsTouch(search: string): boolean {
  return new URLSearchParams(search).get("touch") === "1";
}

interface RuleLike {
  media?: { mediaText: string };
  cssRules?: ArrayLike<RuleLike>;
  styleSheet?: { cssRules: ArrayLike<RuleLike> } | null;
}

/** Rewrite every @media rule under `rules`, nested ones (layers, nesting, imports) included. */
export function rewriteRules(rules: ArrayLike<RuleLike>): number {
  let changed = 0;
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (rule.media && typeof rule.media.mediaText === "string") {
      const next = touchQuery(rule.media.mediaText);
      if (next !== rule.media.mediaText) {
        rule.media.mediaText = next;
        changed++;
      }
    }
    if (rule.cssRules) changed += rewriteRules(rule.cssRules);
    if (rule.styleSheet) changed += rewriteSheet(rule.styleSheet);
  }
  return changed;
}

function rewriteSheet(sheet: { cssRules: ArrayLike<RuleLike> }): number {
  let rules: ArrayLike<RuleLike>;
  try {
    rules = sheet.cssRules;
  } catch {
    // A cross-origin sheet: its rules cannot be read, and none of ours live there.
    return 0;
  }
  return rewriteRules(rules);
}

function rewriteDocument(doc: Document): void {
  for (const sheet of Array.from(doc.styleSheets)) rewriteSheet(sheet as unknown as { cssRules: ArrayLike<RuleLike> });
}

/**
 * Make `win` answer as a touch device. Runs before any app module: shell.ts and
 * the demo host read the pointer once at start. Stylesheets arrive later (Vite
 * injects them as <style> tags and replaces their text on every hot update), so
 * the head is watched and every sheet rewritten again when it changes.
 */
export function installTouchEmulation(win: Window): void {
  const realMatchMedia = win.matchMedia.bind(win);
  win.matchMedia = (query: string) => realMatchMedia(touchQuery(query));
  Object.defineProperty(win.navigator, "maxTouchPoints", { configurable: true, get: () => 5 });

  const doc = win.document;
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      rewriteDocument(doc);
    });
  };
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of Array.from(m.addedNodes)) {
        if (node instanceof HTMLLinkElement) node.addEventListener("load", schedule, { once: true });
      }
    }
    schedule();
  }).observe(doc.head ?? doc.documentElement, { childList: true, subtree: true, characterData: true });
  schedule();
}
