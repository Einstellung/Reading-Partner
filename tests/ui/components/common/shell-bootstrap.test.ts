// The rules of the shared shell start-up (src/ui/components/common/
// useShellBootstrap.ts), which both shells now mount: a stored default model the
// catalog dropped is corrected and written back once on both reads that take
// settings off disk, the deferred read of a sync pull waits for the pending
// save, a provider id the catalog no longer
// carries counts as unconfigured, and the sync-health toast is said once and
// then never again. The hook itself is four lines of wiring around these; they
// are what can be wrong.
//
// The two functions that touch the settings store take it as an argument, so the
// store here is a plain object. mock.module is deliberately not used: it swaps a
// module out for every other test file sharing the worker and is never put back
// (pitfall 119). Run: bun test.

import { expect, test } from "bun:test";
import type { SyncHealthReport } from "../../../../src/platform/sync/health";
import type { ProviderInfo } from "../../../../src/ai/providers";
import { DEFAULT_SETTINGS, type Settings } from "../../../../src/platform/app/settings";
import { defaultModelFor, isSelectableModel } from "../../../../src/ai/providers";
import { corruptFileMessage } from "../../../../src/platform/app/store-errors";
import {
  healthToastMessage,
  isConfigured,
  loadShellSettings,
  pulledSettings,
  type SettingsAccess,
} from "../../../../src/ui/components/common/useShellBootstrap";

const RETIRED = "claude-from-a-previous-build";

// A settings store that records what was written to it and hands back whatever
// is "on disk" at the time it is read.
function fakeStore(stored: Settings): SettingsAccess & { saved: Settings[]; flushes: number } {
  const saved: Settings[] = [];
  const store = {
    saved,
    flushes: 0,
    load: async () => ({ ...stored }),
    save: (settings: Settings) => {
      saved.push(settings);
    },
    flush: async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      store.flushes++;
    },
    deviceOwned: async () => true,
    signedIn: async () => null,
  };
  return store;
}

test("a stored model the catalog dropped is corrected, told, and written back once", async () => {
  const store = fakeStore({
    ...DEFAULT_SETTINGS,
    defaultProviderId: "anthropic-api",
    defaultModelId: RETIRED,
  });

  const { settings, notice } = await loadShellSettings(store);
  expect(settings.defaultModelId).toBe(defaultModelFor("anthropic-api"));
  expect(notice).toContain(RETIRED);
  expect(store.saved).toEqual([settings]);
});

test("settings the catalog still agrees with are not written back at all", async () => {
  const store = fakeStore({
    ...DEFAULT_SETTINGS,
    defaultProviderId: "anthropic-api",
    defaultModelId: defaultModelFor("anthropic-api"),
  });

  const { notice } = await loadShellSettings(store);
  expect(notice).toBeNull();
  expect(store.saved).toEqual([]);
});

// The deferred read races the save debounce: the settings panel can be closed
// inside the 500ms saveSettings holds a change for, and the read would then
// return the file as it was before the edit — this shell would sit on a copy
// without it and its next save would take it back off disk. Without the flush
// the value below is the pre-edit one.
//
// The fake write lands a turn late on purpose. A real flush ends in
// writeTextAtomic -> invoke("write_text_file_atomic"), an IPC round-trip, so the
// file cannot possibly change before the flush promise resolves; a fake that
// assigns before its first await would let `void store.flush()` pass this test,
// which is the one line the whole fix consists of.
test("the deferred read flushes the pending save before it reads", async () => {
  const order: string[] = [];
  let onDisk: Settings = { ...DEFAULT_SETTINGS, aiLanguage: "ja" };
  const edited: Settings = { ...DEFAULT_SETTINGS, aiLanguage: "ko" };

  const adopted = await pulledSettings({
    flush: async () => {
      order.push("flush called");
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      onDisk = edited;
      order.push("bytes down");
    },
    load: async () => {
      order.push("load");
      return onDisk;
    },
    save: () => {},
    deviceOwned: async () => true,
    signedIn: async () => null,
  });

  // The read is taken after the bytes are down, not after the flush was started.
  expect(order).toEqual(["flush called", "bytes down", "load"]);
  expect(adopted.settings.aiLanguage).toBe("ko");
});

// A pull can still land a provider paired with some other provider's model,
// which every call rejects. The merge is no longer the cause — settings.json
// binds the two keys into one group and settles them together (pitfall 237) —
// but a model the provider retired, and a settings file written by a build that
// predates the group, both arrive this way and no merge can see either.
// Correcting at start-up alone is not enough: resolveModel reads settings off
// disk, so lesson prep, the briefing and distillation keep failing on the file
// until the app is restarted.
test("a pull that lands one provider's model under another is corrected and written back", async () => {
  const store = fakeStore({
    ...DEFAULT_SETTINGS,
    defaultProviderId: "deepseek",
    defaultModelId: defaultModelFor("cerebras"),
  });

  const { settings, notice } = await pulledSettings(store);
  expect(store.flushes).toBe(1);
  expect(isSelectableModel("deepseek", settings.defaultModelId)).toBe(true);
  expect(notice).toContain(defaultModelFor("cerebras") as string);
  // On disk too, not only in this shell's copy.
  expect(store.saved).toEqual([settings]);
});

test("a pull whose provider and model still go together writes nothing", async () => {
  const store = fakeStore({
    ...DEFAULT_SETTINGS,
    defaultProviderId: "deepseek",
    defaultModelId: defaultModelFor("deepseek"),
  });

  const { settings, notice } = await pulledSettings(store);
  expect(settings.defaultModelId).toBe(defaultModelFor("deepseek"));
  expect(notice).toBeNull();
  expect(store.saved).toEqual([]);
});

const provider = (id: string, configured: boolean): ProviderInfo =>
  ({ id, name: id, authKind: "apiKey", configured }) as ProviderInfo;

const withProvider = (id: string | null, model: string | null): Settings => ({
  ...DEFAULT_SETTINGS,
  defaultProviderId: id,
  defaultModelId: model,
});

test("a provider id that is not in the list counts as unconfigured", () => {
  const list = [provider("anthropic-api", true)];
  expect(isConfigured(withProvider("anthropic-api", "m"), list)).toBe(true);
  // The id is gone from the catalog (an older build's settings, or one that
  // arrived over sync).
  expect(isConfigured(withProvider("some-retired-provider", "m"), list)).toBe(false);
  // Present but without credentials, and present without a model.
  expect(isConfigured(withProvider("anthropic-api", "m"), [provider("anthropic-api", false)])).toBe(false);
  expect(isConfigured(withProvider("anthropic-api", null), list)).toBe(false);
  expect(isConfigured(withProvider(null, null), list)).toBe(false);
});

const report = (alert: SyncHealthReport["alert"], message: string | null): SyncHealthReport =>
  ({ health: "unknown", alert, message }) as SyncHealthReport;

test("the sync-health toast is said on the alert and never again", () => {
  expect(healthToastMessage(report("none", null), false)).toBeNull();
  // A warning short of an alert keeps the dot and says nothing.
  expect(healthToastMessage(report("notice", "Last sync failed: EIO"), false)).toBeNull();

  expect(healthToastMessage(report("alert", "sync is not running"), false)).toBe(
    "sync is not running",
  );
  // The verdict is re-evaluated on a timer; the same alert is not repeated.
  expect(healthToastMessage(report("alert", "sync is not running"), true)).toBeNull();
});

test("a quarantined file and one that could not be read are told apart", () => {
  expect(corruptFileMessage({ file: "settings.json", savedAs: "settings.json.corrupt-1" })).toContain(
    "set aside as settings.json.corrupt-1",
  );
  expect(corruptFileMessage({ file: "settings.json", savedAs: null })).toContain(
    "won't be overwritten",
  );
});
