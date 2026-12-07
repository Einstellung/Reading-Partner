// What each experiment's switch hides (platform/experiments): the sidebar rows,
// the screens a request may land on, the box cards and the chat cards.

import { expect, test } from "bun:test";
import { hiddenByExperiments, reachableScreen, shellNavItems } from "../../../../src/ui/components/base/shell-nav";
import { shownBoxItems } from "../../../../src/ui/components/companion/box-jump";
import { CARD_REGISTRY } from "../../../../src/ui/components/cardRegistry";
import { gatedRegistry, hiddenCardKinds } from "../../../../src/ui/components/card-gates";
import type { BoxItem } from "../../../../src/box/types";

test("sidebar items include Today and Topics", () => {
  expect(shellNavItems().map((i) => i.id)).toEqual(["today", "topics"]);
});

test("reachableScreen preserves library and settings", () => {
  expect(reachableScreen("library")).toBe("library");
  expect(reachableScreen("settings")).toBe("settings");
  expect(hiddenByExperiments("home", {})).toBe(false);
  expect(hiddenByExperiments("topic", {})).toBe(false);
});

function item(over: Partial<BoxItem>): Pick<BoxItem, "origin" | "kind" | "body"> {
  return { origin: { place: "door", date: "2026-11-14" }, kind: "note", body: "", ...over } as Pick<
    BoxItem,
    "origin" | "kind" | "body"
  >;
}

test("box cards stay visible when no cards are hidden", () => {
  const door = item({});
  const all = [door];
  expect(shownBoxItems(all)).toEqual(all);
  expect(hiddenCardKinds()).toEqual([]);
  expect(gatedRegistry(CARD_REGISTRY, [])).toBe(CARD_REGISTRY);
  expect(CARD_REGISTRY["link-intake"]).toBeDefined();
});
