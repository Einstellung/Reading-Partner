// Which screen of the shell a book was opened from, so the way back out of it
// can say where it goes ("‹ Today", "‹ Topics") instead of a name that may not
// be the destination. The reader closes to whatever screen was showing; the
// sidebar is what knows that screen, and it is not drawn while a book is open,
// so it leaves the answer here as it goes (AppSidebar.tsx).
//
// Module state, not React state: one shell per window, and the reader reads it
// once per render — the value cannot change while the reader is up, since the
// sidebar that writes it is not mounted then.
import type { ShellNavId } from "./shell-nav";

export type ShellOrigin = Exclude<ShellNavId, "settings">;

let origin: ShellOrigin = "today";

// A lit sidebar item, or null for a screen it does not name (which leaves the
// last one standing). Settings is never an origin: a book is not opened from it.
export function rememberShellOrigin(active: ShellNavId | null): void {
  if (active && active !== "settings") origin = active;
}

export function shellOrigin(): ShellOrigin {
  return origin;
}

// The catalog key of the destination's name, the same words as the sidebar.
export function shellOriginLabelKey(at: ShellOrigin = origin): `shell.nav.${ShellOrigin}` {
  return `shell.nav.${at}`;
}

export function resetShellOrigin(): void {
  origin = "today";
}
