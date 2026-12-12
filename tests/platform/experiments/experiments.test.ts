// Settings › Experiments (platform/experiments): the registry, its catalog
// keys, the platform filter, and the switches' round trip through device.json.

import { expect, test } from "bun:test";
import en from "../../../src/i18n/messages/settings/en";
import {
  EXPERIMENTS,
  experimentsFor,
  isOn,
  migrateExperiments,
  withExperiment,
} from "../../../src/platform/experiments/registry";
import { createDeviceStore, type DeviceIo, type DeviceSettings } from "../../../src/platform/app/device";

test("ids are unique", () => {
  const ids = EXPERIMENTS.map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(["companion", "audiobook"]);
});

test("every name and summary key has English copy", () => {
  const catalog = en as unknown as Record<string, unknown>;
  for (const e of EXPERIMENTS) {
    for (const key of [e.name, e.summary]) {
      expect(key.startsWith("settings.")).toBe(true);
      expect(typeof catalog[key.slice("settings.".length)]).toBe("string");
    }
  }
});

test("all experiments are offered on every platform", () => {
  for (const platform of ["ios", "android", "macos", "windows", "linux", "unknown"]) {
    expect(experimentsFor(platform).map((e) => e.id)).toEqual(["companion", "audiobook"]);
  }
});

test("absent means off, and only true is on", () => {
  expect(isOn(undefined, "companion")).toBe(false);
  expect(isOn({}, "companion")).toBe(false);
  expect(isOn({ companion: false }, "companion")).toBe(false);
  expect(isOn({ companion: true }, "companion")).toBe(true);
  expect(isOn({ companion: "yes" } as unknown as Record<string, boolean>, "companion")).toBe(false);
});

// Retired keys (intel, meals) are stripped during migration while companion and other keys ride through.
test("retired intel and meals keys are stripped while remaining keys survive", () => {
  expect(migrateExperiments({ intel: true, meals: true })).toEqual({});
  expect(migrateExperiments({ intel: true, meals: true, companion: true, "read-aloud": false })).toEqual({
    companion: true,
    "read-aloud": false,
  });
});

test("a map with no retired keys is already migrated and is left alone", () => {
  expect(migrateExperiments(undefined)).toBeNull();
  expect(migrateExperiments({})).toBeNull();
  expect(migrateExperiments({ companion: true })).toBeNull();
  expect(migrateExperiments({ companion: false })).toBeNull();
});

test("setting one id keeps every other key, unknown ones included", () => {
  expect(withExperiment({ "read-aloud": true }, "companion", true)).toEqual({
    "read-aloud": true,
    companion: true,
  });
  expect(withExperiment(undefined, "companion", false)).toEqual({ companion: false });
});

function storeOver(stored: Partial<DeviceSettings> | null) {
  let text = stored === null ? null : JSON.stringify(stored);
  const io: DeviceIo = {
    read: async () =>
      text === null ? { status: "missing" } : { status: "ok", value: JSON.parse(text) as Partial<DeviceSettings> },
    write: async (contents: string) => {
      text = contents;
    },
    newId: () => "generated",
  };
  return {
    store: createDeviceStore(io),
    written: () => (text === null ? null : (JSON.parse(text) as Partial<DeviceSettings>)),
  };
}

test("an existing device file without the field reads as all off, and init does not add it", async () => {
  const { store, written } = storeOver({ deviceId: "id-1", autostart: true });
  await store.init();
  expect(store.experiments()).toEqual({});
  expect(written()?.experiments).toBeUndefined();
});

test("a patch writes the switch, keeps an unknown id on disk, and tells subscribers", async () => {
  const { store, written } = storeOver({ deviceId: "id-1", experiments: { "read-aloud": true } });
  await store.init();
  let told = 0;
  const stop = store.subscribe(() => {
    told += 1;
  });
  await store.patch({ experiments: withExperiment(store.experiments(), "companion", true) });
  expect(told).toBe(1);
  expect(written()?.experiments).toEqual({ "read-aloud": true, companion: true });
  expect(isOn(store.experiments(), "companion")).toBe(true);
  stop();
  await store.patch({ autostart: false });
  expect(told).toBe(1);
  // A patch of another field leaves the switches as they were.
  expect(written()?.experiments).toEqual({ "read-aloud": true, companion: true });
});

test("before the file is read every experiment is off", () => {
  const { store } = storeOver({ experiments: { companion: true } });
  expect(isOn(store.experiments(), "companion")).toBe(false);
});
