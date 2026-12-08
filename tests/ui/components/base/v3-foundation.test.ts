// The v3 foundation (docs/ui/v3-体验重构.md): where the way back goes, what
// hidden chrome may be pressed, how presence is stamped, and when a change runs
// as a View Transition.
import { afterEach, expect, test } from "bun:test";

import {
  PRESENCE_MOTION,
  REVEAL_ARM_MS,
  inertWhen,
  presenceState,
} from "../../../../src/ui/components/base/presence";
import {
  rememberShellOrigin,
  resetShellOrigin,
  shellOrigin,
  shellOriginLabelKey,
} from "../../../../src/ui/components/base/shell-origin";
import { beginBookOpen, closeBookToCover } from "../../../../src/ui/components/reader/book-flight/flight";
import { PANEL_COLUMN_QUERY, toggleReaderPanel } from "../../../../src/ui/components/reader/reader-panel-transition";
import { COLUMN_MEDIA_QUERY } from "../../../../src/ui/components/reader/sidebar/sidebar-column";

afterEach(() => resetShellOrigin());

test("the way back names the last screen the sidebar lit, never Settings", () => {
  expect(shellOrigin()).toBe("today");
  rememberShellOrigin("topics");
  expect(shellOrigin()).toBe("topics");
  expect(shellOriginLabelKey()).toBe("shell.nav.topics");
  // Settings is not where a book is opened from, and a screen the sidebar does
  // not name leaves the last one standing.
  rememberShellOrigin("settings");
  rememberShellOrigin(null);
  expect(shellOrigin()).toBe("topics");
});

test("presence is the Radix open/closed pair", () => {
  expect(presenceState(true)).toBe("open");
  expect(presenceState(false)).toBe("closed");
});

test("every presence motion has an exit, and stops under reduced motion", () => {
  for (const motion of Object.values(PRESENCE_MOTION)) {
    expect(motion).toContain("data-[state=open]:animate-in");
    expect(motion).toContain("data-[state=closed]:animate-out");
    expect(motion).toContain("data-[state=closed]:overlay-exit");
    expect(motion).toContain("motion-reduce:data-[state=open]:animate-none");
    expect(motion).toContain("motion-reduce:data-[state=closed]:animate-none");
  }
  // Opacity only for chrome over the page: a transform would capture fixed
  // children (docs/pitfall/89).
  expect(PRESENCE_MOTION.fade).not.toMatch(/zoom|slide/);
});

test("hidden means inert; shown carries no attribute", () => {
  expect(inertWhen(true)).toEqual({ inert: "" });
  expect(inertWhen(false)).toEqual({});
  // Longer than a tap, shorter than the reveal (duration-slow is 400ms).
  expect(REVEAL_ARM_MS).toBeGreaterThan(150);
  expect(REVEAL_ARM_MS).toBeLessThan(400);
});

test("with no document a book opens and closes plainly", () => {
  let shown = 0;
  let closed = 0;
  beginBookOpen("/a.pdf", { doc: undefined }).commit(() => shown++);
  closeBookToCover("/a.pdf", () => closed++, undefined);
  expect([shown, closed]).toEqual([1, 1]);
});

test("the reader panel toggles plainly as a drawer and with no window", () => {
  let toggled = 0;
  toggleReaderPanel(() => toggled++, null);
  const drawerWindow = { matchMedia: () => ({ matches: false }) } as unknown as Window;
  toggleReaderPanel(() => toggled++, drawerWindow);
  expect(toggled).toBe(2);
});

test("the panel transition and the panel agree on where the column starts", () => {
  expect(PANEL_COLUMN_QUERY).toBe(COLUMN_MEDIA_QUERY);
});
