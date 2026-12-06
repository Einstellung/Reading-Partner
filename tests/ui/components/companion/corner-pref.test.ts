// Where the corner companion stands, per device (docs/68).
//
// Run: bun test.

import { expect, test } from "bun:test";

import type { PrefStore } from "../../../../src/ui/components/base/pref-store";
import {
  COMPANION_CORNER_SPOT_KEY,
  readCompanionCornerSpot,
  writeCompanionCornerSpot,
} from "../../../../src/ui/components/companion/corner-pref";
import { CORNER_SPOT_DEFAULT } from "../../../../src/ui/components/companion/corner-drag";

function store(initial: Record<string, string> = {}): PrefStore & { slots: Record<string, string> } {
  const slots = { ...initial };
  return {
    slots,
    getItem: (key) => slots[key] ?? null,
    setItem: (key, value) => {
      slots[key] = value;
    },
  };
}

test("the corner is the bottom right until this device says otherwise", () => {
  expect(readCompanionCornerSpot(store())).toEqual(CORNER_SPOT_DEFAULT);
  expect(readCompanionCornerSpot(null)).toEqual(CORNER_SPOT_DEFAULT);
  expect(readCompanionCornerSpot(store({ [COMPANION_CORNER_SPOT_KEY]: "banana" }))).toEqual(
    CORNER_SPOT_DEFAULT,
  );
});

test("the spot survives the read that follows it", () => {
  const slot = store();
  writeCompanionCornerSpot(slot, { side: "left", lift: 0.42 });
  expect(slot.slots[COMPANION_CORNER_SPOT_KEY]).toBe('{"side":"left","lift":0.42}');
  expect(readCompanionCornerSpot(slot)).toEqual({ side: "left", lift: 0.42 });
});

test("a storage that refuses leaves the corner where it has always been", () => {
  const broken: PrefStore = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  expect(readCompanionCornerSpot(broken)).toEqual(CORNER_SPOT_DEFAULT);
  expect(() => writeCompanionCornerSpot(broken, { side: "left", lift: 0.5 })).not.toThrow();
  expect(() => writeCompanionCornerSpot(null, { side: "left", lift: 0.5 })).not.toThrow();
});
