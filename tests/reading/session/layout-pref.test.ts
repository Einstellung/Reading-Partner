import { expect, test } from "bun:test";
import {
  READER_LAYOUT_KEY,
  readBookLayout,
  writeBookLayout,
  type LayoutStore,
} from "../../../src/reading/session/layout-pref";

function memoryStore(initial: Record<string, string> = {}): LayoutStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

test("returns null when no layout has been chosen on this device", () => {
  const store = memoryStore();
  expect(readBookLayout(store, "book-1")).toBeNull();
  expect(readBookLayout(null, "book-1")).toBeNull();
});

test("persists per-book layout choices independently on this device", () => {
  const store = memoryStore();
  writeBookLayout(store, "book-1", "paged");
  writeBookLayout(store, "book-2", "vertical");
  expect(readBookLayout(store, "book-1")).toBe("paged");
  expect(readBookLayout(store, "book-2")).toBe("vertical");
  expect(readBookLayout(store, "book-3")).toBeNull();

  writeBookLayout(store, "book-1", "vertical");
  expect(readBookLayout(store, "book-1")).toBe("vertical");
});

test("ignores corrupt or invalid values in storage", () => {
  const badJson = memoryStore({ [READER_LAYOUT_KEY]: "{not-json" });
  expect(readBookLayout(badJson, "book-1")).toBeNull();

  const badEntry = memoryStore({ [READER_LAYOUT_KEY]: JSON.stringify({ "book-1": "sideways", "book-2": "paged" }) });
  expect(readBookLayout(badEntry, "book-1")).toBeNull();
  expect(readBookLayout(badEntry, "book-2")).toBe("paged");
});

test("tolerates storage implementations that throw", () => {
  const throwing: LayoutStore = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("quota");
    },
  };
  expect(readBookLayout(throwing, "book-1")).toBeNull();
  expect(() => writeBookLayout(throwing, "book-1", "paged")).not.toThrow();
});
