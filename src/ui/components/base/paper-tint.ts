// The app-wide theme: where the choice is kept and how it reaches the page.
// The palettes are in styles.css under `:root`, `[data-tint="paper"]`, and
// `[data-tint="dark"]`; all this decides is what `data-tint` value sits on
// <html>.
//
// Applied to the whole app rather than to the reader alone. localStorage rather
// than settings.json or device.json because it is a per-device view preference
// and must be read synchronously before React mounts so frame 0 never flashes
// white.

export type AppTheme = "default" | "paper" | "dark";

// The contract the reader's page tinting is written against: this attribute,
// this value for paper, `"dark"` for dark, and absent when default.
export const TINT_ATTRIBUTE = "data-tint";
export const PAPER_TINT = "paper";

export const PAPER_TINT_KEY = "paper-tint";

// Only the two methods this needs, so the tests can pass a plain object.
export interface TintStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readAppTheme(store: TintStore | null): AppTheme {
  try {
    const val = store?.getItem(PAPER_TINT_KEY);
    if (val === "1") return "paper";
    if (val === "dark") return "dark";
    return "default";
  } catch {
    // A storage that throws on read is a storage that is not there.
    return "default";
  }
}

export function writeAppTheme(store: TintStore | null, theme: AppTheme): void {
  try {
    const val = theme === "paper" ? "1" : theme === "dark" ? "dark" : "0";
    store?.setItem(PAPER_TINT_KEY, val);
  } catch {
    // Full or disabled storage: the choice still holds for this session.
  }
}

// Off unless the slot holds exactly the on marker. A hand-edited or half-written
// value reads as off rather than on.
export function readPaperTint(store: TintStore | null): boolean {
  return readAppTheme(store) === "paper";
}

export function writePaperTint(store: TintStore | null, on: boolean): void {
  writeAppTheme(store, on ? "paper" : "default");
}

// Only what applying the tint calls, so a test needs no DOM.
export interface TintRoot {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export function applyAppTheme(root: TintRoot | null, theme: AppTheme): void {
  if (!root) return;
  if (theme === "paper") root.setAttribute(TINT_ATTRIBUTE, PAPER_TINT);
  else if (theme === "dark") root.setAttribute(TINT_ATTRIBUTE, "dark");
  else root.removeAttribute(TINT_ATTRIBUTE);
}

export function applyPaperTint(root: TintRoot | null, on: boolean): void {
  applyAppTheme(root, on ? "paper" : "default");
}

// Absent or throwing in a webview that disallows storage, in which case the tint
// is off every launch and the switch still works for the session.
export function browserTintStore(win: Window): TintStore | null {
  try {
    return win.localStorage ?? null;
  } catch {
    return null;
  }
}

export function initAppTheme(win: Window): AppTheme {
  const theme = readAppTheme(browserTintStore(win));
  applyAppTheme(win.document?.documentElement ?? null, theme);
  return theme;
}

// The whole startup path: read the stored choice and put it on <html>. Called
// from main.tsx before React mounts, so the first frame the user sees is already
// the right colour (applies "paper" or "dark", or clears the attribute for default).
export function initPaperTint(win: Window): boolean {
  return initAppTheme(win) === "paper";
}
