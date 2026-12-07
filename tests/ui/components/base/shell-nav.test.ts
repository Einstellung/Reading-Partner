// The shell sidebar's model (src/ui/components/base/shell-nav.ts): which items
// it has, which of them the settings decide, where each one goes, and which one
// is lit for a given screen. Run: bun test.

import { expect, test } from "bun:test";
import { translate } from "../../../../src/i18n";
import {
  activeNavFor,
  reachableScreen,
  screenForNav,
  shellNavItems,
  SHELL_NAV_ITEMS,
  type HomeScreen,
} from "../../../../src/ui/components/base/shell-nav";

test("the sidebar's items are in the order a day uses them", () => {
  expect(SHELL_NAV_ITEMS.map((i) => i.id)).toEqual(["today", "topics"]);
  expect(SHELL_NAV_ITEMS.map((i) => translate("en", i.labelKey))).toEqual(["Today", "Topics"]);
  expect(shellNavItems().map((i) => i.id)).toEqual(["today", "topics"]);
});

test("each item opens its screen", () => {
  expect(screenForNav("today")).toBe("vestibule");
  expect(screenForNav("topics")).toBe("library");
  expect(reachableScreen("vestibule")).toBe("vestibule");
});

// Round trip: whatever an item opens lights that same item back up, or the
// sidebar goes dark the moment it is used.
test("what an item opens lights that item", () => {
  for (const item of SHELL_NAV_ITEMS) {
    expect(activeNavFor(screenForNav(item.id))).toBe(item.id);
  }
});

test("no screen is left without an item, and the reader has none", () => {
  const screens: HomeScreen[] = ["vestibule", "library", "settings"];
  for (const s of screens) expect(activeNavFor(s)).not.toBe(null);
  expect(activeNavFor(null)).toBe(null);
});

// Settings is a screen of the content area, not a view laid over it (docs/51),
// so it is in the union and it lights the row pinned at the sidebar's foot —
// which is why it is a nav id without being one of the items above.
test("Settings is a screen, and it lights the row at the foot", () => {
  expect(screenForNav("settings")).toBe("settings");
  expect(activeNavFor("settings")).toBe("settings");
  expect(SHELL_NAV_ITEMS.map((i) => i.id)).not.toContain("settings");
});
