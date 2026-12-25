// A device whose settings name the Claude subscription sign-in ("anthropic",
// removed): device.json or the synced settings.json, they read as no provider
// and the background work fails the way it does on a device that never had one.
// Run: bun test.

import * as fs from "@tauri-apps/plugin-fs";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { callModel, resolveModel } from "../../src/ai/model-call";
import { defaultModelFor, listProviders, resolveCall, signedInProvider } from "../../src/ai/providers";
import type { ProviderId } from "../../src/ai/auth/provider-ids";
import { runDreamIfOwed } from "../../src/memory/dream/live";
import { registerDistillSource } from "../../src/memory/distill/sources";
import { rebuildSweepsForTests, sweepDistillation } from "../../src/memory/live/live";
import { serializeObservation } from "../../src/memory/observations/files";
import { initDeviceSettings } from "../../src/platform/app/device";
import * as events from "../../src/platform/app/events";
import type { EventPayload, EventType } from "../../src/platform/app/events";
import {
  DEFAULT_SETTINGS,
  flushSettings,
  loadSettings,
  rebuildSettingsStoreForTests,
  saveSettings,
  settingsDeviceOwned,
} from "../../src/platform/app/settings";
import * as topics from "../../src/platform/app/topics";
import type { Topic } from "../../src/platform/app/topics";
import { isConfigured, loadShellSettings } from "../../src/ui/components/common/useShellBootstrap";
import { installAppData, type FakeDisk } from "../support/appdata-fake";
import { observation } from "../support/memory-fixtures";

const NAMED = {
  defaultProviderId: "anthropic",
  defaultModelId: "claude-opus-4-8",
  everydayModelId: "claude-haiku-4-5",
  voiceFrontModelId: "claude-haiku-4-5",
};
const NONE = { defaultProviderId: null, defaultModelId: null, everydayModelId: null, voiceFrontModelId: null };
const TOKEN = { type: "oauth", access: "sk-ant-oat-not-real", refresh: "r", expires: Date.now() + 3_600_000 };

let disk: FakeDisk;
let logged: { type: EventType; payload: EventPayload }[];
let fetched: string[];
let undoSource: () => void = () => {};
const realFetch = globalThis.fetch;

beforeEach(() => {
  disk = installAppData();
  rebuildSettingsStoreForTests();
  rebuildSweepsForTests();
  logged = [];
  fetched = [];
  spyOn(events, "logEvent").mockImplementation((_topicId, type, payload = {}) => {
    logged.push({ type, payload });
  });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    throw new Error("no network here");
  }) as unknown as typeof globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  undoSource();
  undoSource = () => {};
});

const shell = () =>
  loadShellSettings({
    load: loadSettings,
    save: saveSettings,
    flush: flushSettings,
    deviceOwned: settingsDeviceOwned,
    signedIn: signedInProvider,
  });

const put = (file: string, value: unknown) => disk.files.set(file, JSON.stringify(value));

test("device.json that names it reads as no provider, models and all", async () => {
  put("device.json", { deviceId: "d1", ...NAMED });
  put("credentials.json", { anthropic: TOKEN });
  const { settings, notice } = await shell();
  expect(settings).toMatchObject(NONE);
  expect(notice).toBeNull();
  expect(isConfigured(settings, await listProviders())).toBe(false);
});

test("a synced settings.json that names it reads as no provider and keeps its own values for older builds", async () => {
  put("settings.json", { ...DEFAULT_SETTINGS, ...NAMED, aiLanguage: "ja" });
  put("credentials.json", { anthropic: TOKEN });
  const { settings } = await shell();
  expect(settings).toMatchObject({ ...NONE, aiLanguage: "ja" });
  await flushSettings();
  expect(JSON.parse(disk.files.get("settings.json")!)).toMatchObject(NAMED);
  expect(JSON.parse(disk.files.get("device.json")!)).toMatchObject(NONE);
});

test("a synced settings.json that names it leaves a device signed in elsewhere on its own provider", async () => {
  put("settings.json", { ...DEFAULT_SETTINGS, ...NAMED });
  put("credentials.json", { deepseek: { type: "apiKey", key: "k" } });
  expect((await shell()).settings).toMatchObject({
    defaultProviderId: "deepseek",
    defaultModelId: defaultModelFor("deepseek"),
    everydayModelId: null,
  });
});

test("an old file's briefing model does not come back as the everyday one", async () => {
  put("settings.json", { defaultProviderId: "anthropic", defaultModelId: "opus", briefingModelId: "haiku" });
  expect(await loadSettings()).toMatchObject(NONE);
});

test("a call fails as no-provider and the old token is sent nowhere", async () => {
  put("device.json", { deviceId: "d1", ...NAMED });
  put("credentials.json", { anthropic: TOKEN });
  const refusal = { message: "no default AI provider configured (Settings)", terminal: true };
  await expect(resolveModel("chat")).rejects.toMatchObject(refusal);
  const quiet = { signal: new AbortController().signal, onProgress: () => {} };
  await expect(callModel("prep", "plan", "s", "t", quiet)).rejects.toMatchObject(refusal);
  expect(fetched).toEqual([]);
});

// A queued book translation keeps the model it was asked for with.
test("a stored job that names it is told the provider is not connected", async () => {
  await expect(resolveCall("anthropic" as ProviderId, "claude-opus-4-8", [])).rejects.toThrow("is not connected");
  await expect(resolveCall("anthropic-api" as ProviderId, "claude-opus-4-8", [])).rejects.toThrow("is not connected");
});

test("anthropic-api in device.json or synced settings.json reads as no provider and sends nothing", async () => {
  const namedApi = { ...NAMED, defaultProviderId: "anthropic-api" };
  const apiKey = { type: "apiKey", key: "sk-ant-api03-not-real" };
  put("device.json", { deviceId: "d1", ...namedApi });
  put("credentials.json", { "anthropic-api": apiKey });
  const fromDevice = await shell();
  expect(fromDevice.settings).toMatchObject(NONE);
  expect(fromDevice.notice).toBeNull();
  expect(isConfigured(fromDevice.settings, await listProviders())).toBe(false);
  const refusal = { message: "no default AI provider configured (Settings)", terminal: true };
  await expect(resolveModel("chat")).rejects.toMatchObject(refusal);
  expect(fetched).toEqual([]);

  disk.files.delete("device.json");
  rebuildSettingsStoreForTests();
  put("settings.json", { ...DEFAULT_SETTINGS, ...namedApi, aiLanguage: "ja" });
  const fromSettings = await shell();
  expect(fromSettings.settings).toMatchObject({ ...NONE, aiLanguage: "ja" });
  await flushSettings();
  expect(JSON.parse(disk.files.get("settings.json")!)).toMatchObject(namedApi);
  expect(JSON.parse(disk.files.get("device.json")!)).toMatchObject(NONE);
});

// --- background work, beside a device that never had a provider --------------

const DEVICES = {
  "the retired provider": { deviceId: "d1", ...NAMED },
  "no provider": { deviceId: "d1", ...NONE },
};

async function distillOn(device: unknown): Promise<EventPayload[]> {
  put("device.json", device);
  put("credentials.json", { anthropic: TOKEN });
  spyOn(topics, "listTopics").mockResolvedValue([{ id: "t", name: "minds" } as Topic]);
  undoSource = registerDistillSource({
    kind: "retell-thread",
    listUnits: async () => [
      {
        cursor: "distilledMessages",
        id: "retell-thread-1",
        topicId: "t",
        label: "A Brief History of Intelligence",
        messages: [
          { role: "ai", text: "What is the argument resting on?", ts: 100 },
          { role: "user", text: "the lesion studies", ts: 200 },
        ],
        retell: { retellId: "r1", retellName: "A Brief History", materials: ["A Brief History"] },
      },
    ],
    cursor: "distilledMessages",
    afterEnd: "keep",
  });
  await sweepDistillation("timer");
  return logged.filter((e) => e.type === "distill-failed").map((e) => e.payload);
}

for (const [name, device] of Object.entries(DEVICES)) {
  test(`a distillation pass on ${name} fails at setup`, async () => {
    const failures = await distillOn(device);
    expect(failures).toHaveLength(1);
    expect(JSON.stringify(failures[0])).toContain("no default AI provider configured");
    expect(failures[0]).toMatchObject({ trigger: "timer", errorName: "ModelCallError" });
    expect(fetched).toEqual([]);
  });
}

// Far ahead of any other run's clock: the gate is the process's.
const AT = { "the retired provider": Date.UTC(2090, 0, 1), "no provider": Date.UTC(2090, 0, 3) };

for (const [name, device] of Object.entries(DEVICES)) {
  test(`a dream on ${name} fails and counts as one failure of the day`, async () => {
    put("device.json", device);
    put("credentials.json", { anthropic: TOKEN });
    for (let n = 1; n <= 5; n++) {
      const id = `m-${String(n).padStart(16, "0")}`;
      disk.files.set(`observations/${id}.md`, serializeObservation(observation({ id })));
    }
    // The fake's readDir is flat; the observations sit in a directory.
    spyOn(fs, "readDir").mockImplementation(async (dir) =>
      [...disk.files.keys()]
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => ({ name: path.slice(`${dir}/`.length), isFile: true, isDirectory: false, isSymlink: false })),
    );
    await initDeviceSettings();
    const result = await runDreamIfOwed(AT[name as keyof typeof AT]);
    expect(result).toMatchObject({
      outcome: "failed",
      failure: { name: "ModelCallError", message: "no default AI provider configured (Settings)" },
    });
    expect(JSON.parse(disk.files.get("dream-state.json")!)).toMatchObject({ failuresToday: 1 });
    expect(fetched).toEqual([]);
  });
}
