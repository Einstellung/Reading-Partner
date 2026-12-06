// App settings. Most of them are the account's and live in AppData/settings.json,
// which syncs; the few that only mean something next to a credential that does
// not sync are this device's and live in device.json (DEVICE_SETTING_KEYS
// below). Callers see one Settings object either way; the store splits it on
// the way to disk and joins it on the way back. Debounced, failures surfaced.

import type { ThinkingLevel } from "@earendil-works/pi-ai";
import { readGuardedJson, writeTextAtomic, type GuardedRead } from "./atomic-fs";
import { createDebouncedWriter, WINDOW_TIMER } from "./debounced-writer";
import { loadDeviceSettings, patchDeviceSettings } from "./device";
import { observeAppExit } from "./lifecycle";
import { reportStoreError } from "./store-errors";

// Exported so a shell can recognise its own file among the paths a sync pull
// wrote (settingsAfterPull below).
export const SETTINGS_FILE = "settings.json";
const SAVE_DEBOUNCE = 500;

// The thinking levels we expose in the UI. pi-ai supports more ("minimal",
// "xhigh", "max"); we keep the subset small. "off" means don't pass reasoning at
// all. On adaptive-thinking models (Claude 4.5+) the level is an effort hint —
// the model still decides per-request whether and how much to think.
export type ThinkingSetting = "off" | "low" | "medium" | "high";

// Map a setting to pi-ai's ThinkingLevel. "off" -> undefined (omit reasoning).
export function toReasoning(setting: ThinkingSetting): ThinkingLevel | undefined {
  return setting === "off" ? undefined : setting;
}

// The language the AI writes its user-facing output in. "auto" mirrors the
// user's own language (the default, no instruction added); every other value
// pins output to that language across chat, notes, slides, and the briefing.
export type AiLanguage =
  | "auto"
  | "en"
  | "zh-CN"
  | "ja"
  | "ko"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "ru";

// The native name each language is labelled with, in the UI dropdown and inside
// the prompt instruction itself.
const AI_LANGUAGE_NAMES: Record<Exclude<AiLanguage, "auto">, string> = {
  en: "English",
  "zh-CN": "简体中文",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
  ru: "Русский",
};

// Options for the settings dropdown, in display order. "auto" leads.
export const AI_LANGUAGE_OPTIONS: { value: AiLanguage; label: string }[] = [
  { value: "auto", label: "Auto (match my language)" },
  ...(Object.keys(AI_LANGUAGE_NAMES) as Exclude<AiLanguage, "auto">[]).map((value) => ({
    value,
    label: AI_LANGUAGE_NAMES[value],
  })),
];

// Which language the phone listens for when dictating on device (docs/15).
//
// BCP-47 as SpeechTranscriber spells it, because the value is passed straight to
// the plugin and matched against `SpeechTranscriber.supportedLocales` — the only
// test that means anything there (docs/33).
//
// There is no "auto". Following the device's own language is what produced
// eleven holds of Chinese speech transcribed by the en-US model on 2026-08-17
// ("注意力机制取代了循环结构" came back as "2 E D, teacher, Chidalo, Shun."), because
// this reader's phone is en-US and they talk to the AI in Chinese. Getting it
// wrong is not a degraded transcript, it is a confident wrong one.
export type DictationLocale = "zh-CN" | "en-US";

// Two entries, hardcoded, and it should be more. The device really supports
// thirty (docs/33) and the honest list is `SpeechTranscriber.supportedLocales`,
// but reading it from the webview needs a command the plugin does not have, and
// adding one to widen a dropdown was not worth the surface. These two are the
// ones this reader uses; widen it when the list can be asked for.
export const DICTATION_LOCALE_OPTIONS: { value: DictationLocale; label: string }[] = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en-US", label: "English (US)" },
];

// One sentence appended to a system prompt to pin user-facing output to the
// chosen language. Empty for "auto" (no instruction — the surface keeps its own
// default, usually mirroring the user's language).
export function languageInstruction(aiLanguage: AiLanguage): string {
  if (aiLanguage === "auto") return "";
  const name = AI_LANGUAGE_NAMES[aiLanguage];
  return `Respond in ${name}. All user-facing output must be written in ${name}.`;
}

// The native display name for a set language, or null for "auto". Prompt
// builders that already hardcode an output language in a sentence use this to
// template the target language into that same sentence, instead of appending a
// second, standalone pin that would contradict the hardcoded one. The prompt
// then carries exactly one language directive.
export function aiLanguageName(aiLanguage: AiLanguage): string | null {
  return aiLanguage === "auto" ? null : AI_LANGUAGE_NAMES[aiLanguage];
}

export interface Settings {
  // The provider and model a call goes to. Per device (DEVICE_SETTING_KEYS):
  // the credential that makes them callable is in credentials.json, which does
  // not sync, so one device's choice carried to another names a provider that
  // device may not be signed in to.
  defaultProviderId: string | null;
  defaultModelId: string | null;
  // What the app's everyday work runs on: the routine turns nobody is waiting
  // for, as against the conversations the reader is having (docs/75). A model id
  // only, under defaultProviderId: the credential layer keeps one provider
  // signed in at a time (credentials.ts is single-active), so a second provider
  // named here would have no key to call with. null follows defaultModelId.
  //
  // Which work is everyday is decided in code and never here (src/ai/model-tier.ts):
  // this field says what that tier runs on, not what is in it.
  //
  // It used to be briefingModelId, and an older file's value is read as this one
  // (migrateSettings below). The briefing was the first thing in the app that
  // spent money with nobody watching; it is no longer the only one.
  everydayModelId: string | null;
  // The voice call's front (docs/companion/136): the model it answers on, null
  // following the talk model, and whether it thinks at all. Per device, with
  // the models.
  voiceFrontModelId: string | null;
  voiceFrontThinking: "off" | "low";
  // Optional Semantic Scholar API key. When set, prep fetches use it instead of
  // the shared free rate-limit pool.
  semanticScholarApiKey: string | null;
  // Optional OpenAlex API key (docs/info/92). Without one OpenAlex still answers,
  // at a lower request limit; with one the limits rise. Synced like the key above.
  openAlexApiKey: string | null;
  // The reader's own Google Programmable Search key and search engine id
  // (docs/73 图片). Both or neither: with them the meals screen looks a dish
  // up in a general web image search, which has a picture for any name the
  // model invents; without them it falls back to Openverse, which only knows
  // dishes that have a name. An ordinary synced setting like the key above —
  // it buys a hundred free searches a day, not a voice.
  // How hard the model thinks for chat/distillation and for lesson prep. Omitted
  // silently on models that don't support reasoning.
  chatThinking: ThinkingSetting;
  prepThinking: ThinkingSetting;
  // The briefing's two stages, which used to borrow chatThinking and
  // prepThinking respectively. Screening runs over the whole day's headlines and
  // answers a coarse question, so it is the cheap one; analysis reads the bodies
  // that got through. The defaults are the two values they borrowed, so a
  // briefing does the same work it did before anyone opens this setting.
  briefingScreenThinking: ThinkingSetting;
  briefingThinking: ThinkingSetting;
  // Voice-input STT endpoint (docs/15). Per device, like the provider above: the
  // key lives in credentials.json, which does not sync, and a host from one
  // device is the wrong host for another device's key. null falls back to the
  // built-in SiliconFlow SenseVoice defaults (see src/ai/voice/config.ts).
  sttApiBase: string | null;
  sttModel: string | null;
  // Which language the phone's on-device dictation listens for (docs/15). A
  // setting rather than the device's own language, because cross-language
  // decoding is total rather than degraded (docs/33): a Chinese sentence spoken
  // into the en-US model comes back as plausible English words, not as bad
  // Chinese, and this reader's phone is en-US while they talk to the AI in
  // Chinese. Defaults to zh-CN for that reason. Desktop ignores it — that path
  // records a WAV and ships it to an STT host, which detects the language
  // itself.
  dictationLocale: DictationLocale;
  // Language the AI writes its user-facing output in. "auto" mirrors the user's
  // own language; every other value pins output to that language.
  aiLanguage: AiLanguage;
  // No longer read: the meals line is the Meals experiment now, per device
  // (platform/experiments). Kept so an old file's value rides through untouched.
  //
  // Whether the meals screen is there at all (docs/73). Off by default and
  // opt-in, because it is the first thing the companion does that has nothing
  // to do with reading. It hides the entry and nothing else: a reader who turns
  // it off keeps their week, their list and everything they have said, and
  // turning it back on finds them there.
  //
  // Synced, like every other field here: which lines the account uses is an
  // answer the account gives, not one each device gives (unlike
  // backgroundCollect, which moved to device.json for the opposite reason).
  meals: boolean;
  // What the companion in the corner is called (docs/companion/90). The
  // reader's choice; "" (or only whitespace) means DEFAULT_COMPANION_NAME. Read
  // it through companionNameOf, never raw: the value goes into prompts.
  //
  // Synced, like meals: the companion is the account's, the same one on every
  // device.
  companionName: string;
  // illustrationApiBase and illustrationModel used to be here: the base URL and
  // model of the image relay the deck drew its illustrations from. The deck is
  // gone (docs/44) and nothing spends that key any more. Left in the file for
  // the same reason as the keys below.
  //
  // autoNotes used to be here (docs/09): a switch for "I don't want to spend
  // this". Deleted 2026-08-19 — money is not the constraint, and preparation is
  // now started by the two entries that mean it (reading/prep/trigger.ts), the
  // same reasoning that deleted the classroom switch. An old file still carrying
  // the key rides through load/save as an unknown key, like the two below.
  //
  // backgroundCollect and fingerDraw used to be here and moved to device.json
  // (docs/36): one is "does this machine collect", the other "does this machine
  // have a stylus", and neither is an answer the account can give for every
  // device. The keys are deliberately not deleted from the file — a device still
  // on the old build reads its own copy, and a fields merge that saw one side
  // drop a key would carry the deletion to it. They ride through load/save as
  // unknown keys; nothing here reads them after the one-time migration in
  // device.ts. fingerDraw has since gone from device.json too (docs/82).
}

export const DEFAULT_SETTINGS: Settings = {
  defaultProviderId: null,
  defaultModelId: null,
  everydayModelId: null,
  voiceFrontModelId: null,
  voiceFrontThinking: "off",
  semanticScholarApiKey: null,
  openAlexApiKey: null,
  chatThinking: "low",
  prepThinking: "medium",
  briefingScreenThinking: "low",
  briefingThinking: "medium",
  sttApiBase: null,
  sttModel: null,
  dictationLocale: "zh-CN",
  aiLanguage: "auto",
  meals: false,
  companionName: "",
};

/** The companion's name when the reader has not given it one. */
export const DEFAULT_COMPANION_NAME = "Kris";

/** The longest name a prompt is handed, in characters. */
export const COMPANION_NAME_CAP = 24;

/**
 * The companion's name as prompts use it: whitespace collapsed (a newline in a
 * name would be a line of prompt), capped, and the default where nothing is
 * left. A non-string value from a hand-edited or damaged file reads as unset.
 */
export function companionNameOf(settings: Pick<Settings, "companionName">): string {
  const raw: unknown = settings.companionName;
  if (typeof raw !== "string") return DEFAULT_COMPANION_NAME;
  const name = Array.from(raw.replace(/\s+/g, " ").trim()).slice(0, COMPANION_NAME_CAP).join("").trim();
  return name === "" ? DEFAULT_COMPANION_NAME : name;
}

const DEFAULTS = DEFAULT_SETTINGS;

// The settings that live in device.json rather than settings.json (docs/36).
// The rule: a setting that only works together with a credential that does not
// sync is the device's. The provider and its models go with the provider
// credential; the STT host and model go with the STT key.
export const DEVICE_SETTING_KEYS = [
  "defaultProviderId",
  "defaultModelId",
  "everydayModelId",
  "voiceFrontModelId",
  "voiceFrontThinking",
  "sttApiBase",
  "sttModel",
] as const;
export type DeviceSettingKey = (typeof DEVICE_SETTING_KEYS)[number];
export type DeviceBoundSettings = Pick<Settings, DeviceSettingKey>;

// Provider ids this app offered once and no longer does. A file that names one
// reads as a device with no provider, and its stored token is deleted
// (dropRetiredCredentials, ai/auth/credentials.ts). "anthropic" was the Claude
// subscription sign-in.
export const RETIRED_PROVIDER_IDS: readonly string[] = ["anthropic"];

// The models go with the provider: an id means nothing under another one.
function withoutRetiredProvider(settings: Settings): Settings {
  if (!settings.defaultProviderId || !RETIRED_PROVIDER_IDS.includes(settings.defaultProviderId)) return settings;
  return {
    ...settings,
    defaultProviderId: null,
    defaultModelId: null,
    everydayModelId: null,
    voiceFrontModelId: null,
  };
}

export function deviceBoundOf(settings: Settings): DeviceBoundSettings {
  const out = {} as Record<DeviceSettingKey, string | null>;
  for (const key of DEVICE_SETTING_KEYS) out[key] = settings[key];
  return out as DeviceBoundSettings;
}

// settings.json as a save writes it: everything the account owns from the
// shell's copy, and the device keys exactly as the file already had them.
// Those are not updated any more but not dropped either: a device still on an
// older build reads its provider from here, and a fields merge that saw one
// side drop a key would carry the deletion to it.
export function accountFileOf(settings: Settings, onDisk: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...settings };
  for (const key of DEVICE_SETTING_KEYS) {
    if (key in onDisk) out[key] = onDisk[key];
    else delete out[key];
  }
  return out;
}

// The key everydayModelId was called before the everyday tier had more than the
// briefing in it (docs/75).
const LEGACY_BRIEFING_MODEL = "briefingModelId";

// What a file on disk loads as. The defaults under it, then the file over them,
// then the one rename: a file that names a briefing model and no everyday model
// is a file written before the rename, and that model is what the everyday tier
// runs on. A reader who picked a cheaper model for the night keeps it instead of
// being moved back onto the model they talk to.
//
// The old key is not deleted from the object, so the next save writes it back
// out. A device still on the old build reads its own copy of settings.json, and
// the fields merge a sync does (sync/merge/fields.ts) would carry a dropped key
// to it as a deletion — the same reason autoNotes and backgroundCollect are
// still in the file.
//
// A companionName that is not a string (a hand edit, a damaged file) loads as
// unset rather than reaching a text field that expects one.
export function migrateSettings(raw: Partial<Settings>): Settings {
  const merged = { ...DEFAULTS, ...raw };
  if (typeof merged.companionName !== "string") merged.companionName = "";
  if (raw.everydayModelId !== undefined) return merged;
  const legacy = (raw as Record<string, unknown>)[LEGACY_BRIEFING_MODEL];
  return typeof legacy === "string" ? { ...merged, everydayModelId: legacy } : merged;
}

// Everything the store reaches outside itself: the file, the clock, and the way
// out of the app. Passed in rather than imported, so a test can run the real
// store against an in-memory file on a fake clock. The alternative — swapping
// atomic-fs out with mock.module — rewrites the module registry for every other
// test file that shares the worker, and bun never unwinds it (pitfall 119).
export interface SettingsIo {
  // The guarded read, so the quarantine policy stays in atomic-fs. "corrupt"
  // with no quarantine copy is the case a load raises on and a save refuses to
  // write over; it is read on both paths, not remembered between them.
  read: () => Promise<GuardedRead<Partial<Settings>>>;
  write: (contents: string) => Promise<void>;
  // This device's values for DEVICE_SETTING_KEYS: only the keys device.json
  // actually has, so a device that has not taken them over yet still reads the
  // ones in settings.json.
  readDevice: () => Promise<Partial<DeviceBoundSettings>>;
  writeDevice: (values: DeviceBoundSettings) => Promise<void>;
  schedule: (fn: () => void, ms: number) => number;
  cancel: (id: number) => void;
  // Bound once, on the first save: the last 500ms of a session are settings the
  // user changed and then quit, and on iOS the webview is suspended without the
  // timer ever firing. Not bound at import time, so a headless caller that only
  // reads settings never touches the DOM.
  bindExit: (flush: () => void) => void;
  // Where a failed write goes. Passed in like everything else here rather than
  // registered afterwards, so there is no window in which the store has a
  // failure to report and nowhere to report it (store-errors.ts).
  onError: (e: unknown) => void;
}

export interface SettingsStore {
  load: () => Promise<Settings>;
  save: (settings: Settings) => void;
  // Write whatever the debounce is holding and wait for it to land. Anyone about
  // to read settings.json back has to call this first, or they read the file as
  // it was before the last 500ms of edits (see pulledSettings in the shell
  // bootstrap).
  flush: () => Promise<void>;
  // Whether device.json already holds this device's provider/model. False on
  // the first start after the update; the shell then decides what this device
  // takes over (loadShellSettings).
  deviceOwned: () => Promise<boolean>;
}

export function createSettingsStore(io: SettingsIo): SettingsStore {
  // The settings a debounce is holding, so the write — which runs later, off the
  // writer's chain — has something to serialise.
  let pending: Settings | null = null;

  // One file, so one key. The debounce, the single flush on the way out and the
  // chaining of writes in flight are all the shared writer's
  // (debounced-writer.ts); what is left here is what to write and when not to.
  const writer = createDebouncedWriter<string>({
    write: async () => {
      if (pending === null) return;
      // The one store in platform/app whose save does not already read the file:
      // a shell holds settings.json whole in memory and every save serialises
      // that whole copy, so a shell that never got the file would write the
      // defaults it started on over a real provider and real keys. The disk is
      // asked here, at the moment of the write. It used to be asked once and
      // remembered in a flag, which answered for the rest of the process — for
      // files it had never read, and long after the one it had read came back.
      //
      // The cost is one read on the way out of the app, where a suspended
      // webview may not get it and the last 500ms of edits are then lost. That
      // is one setting change; the other side of the trade is a shell that never
      // read the file flattening a real provider and real keys.
      const read = await io.read();
      if (read.status === "corrupt" && read.savedAs === null) {
        throw new Error(`${SETTINGS_FILE} could not be read; refusing to overwrite it`);
      }
      const settings = pending;
      await io.writeDevice(deviceBoundOf(settings));
      const onDisk = read.status === "ok" ? (read.value as Record<string, unknown>) : {};
      const next = accountFileOf(settings, onDisk);
      // A change that was only the device's leaves the account file as it was,
      // so a model switch on one device is not an upload for all of them.
      if (read.status === "ok" && JSON.stringify(next) === JSON.stringify(onDisk)) return;
      await io.write(JSON.stringify(next, null, 2));
    },
    debounceMs: SAVE_DEBOUNCE,
    onError: io.onError,
    timer: { schedule: io.schedule, cancel: io.cancel },
    exit: io.bindExit,
  });

  // The defaults are the answer for a file that is not there, and for one whose
  // bad content has just been moved aside. They are not the answer for a file
  // that is sitting there unread: a caller handed them would show the user a
  // provider and a language they have not got.
  async function load(): Promise<Settings> {
    const read = await io.read();
    if (read.status === "corrupt" && read.savedAs === null) {
      throw new Error(`${SETTINGS_FILE} could not be read`);
    }
    const account = read.status === "ok" ? migrateSettings(read.value) : { ...DEFAULTS };
    return withoutRetiredProvider({ ...account, ...(await io.readDevice()) });
  }

  // Debounced write; a failure is reported (never silently lost, pitfall 09).
  function save(settings: Settings): void {
    pending = settings;
    writer.schedule(SETTINGS_FILE);
  }

  return {
    load,
    save,
    flush: writer.flush,
    deviceOwned: async () => "defaultProviderId" in (await io.readDevice()),
  };
}

function liveStore(): SettingsStore {
  return createSettingsStore({
    read: () =>
      readGuardedJson<Partial<Settings>>(SETTINGS_FILE, (raw) =>
        raw && typeof raw === "object" ? (raw as Partial<Settings>) : null,
      ),
    write: (contents) => writeTextAtomic(SETTINGS_FILE, contents),
    readDevice: async () => {
      const device = (await loadDeviceSettings()) as Partial<Record<DeviceSettingKey, unknown>>;
      const out: Partial<Record<DeviceSettingKey, string | null>> = {};
      for (const key of DEVICE_SETTING_KEYS) {
        const value = device[key];
        if (key === "voiceFrontThinking") {
          if (value === "off" || value === "low") out[key] = value;
        } else if (value === null || typeof value === "string") out[key] = value;
      }
      return out as Partial<DeviceBoundSettings>;
    },
    // Read first so the patch lands on device.json as it is on disk, not on
    // whatever copy the device store last cached.
    writeDevice: async (values) => {
      await loadDeviceSettings();
      await patchDeviceSettings(values);
    },
    // The shared writer's timer, which looks the window up per call. Reaching
    // for window.setTimeout here instead is a ReferenceError out of saveSettings
    // in any run that has no window, thrown before the debounce it was meant to
    // start (debounced-writer.ts: WINDOW_TIMER).
    schedule: WINDOW_TIMER.schedule,
    cancel: WINDOW_TIMER.cancel,
    bindExit: (flush) => {
      if (typeof window === "undefined") return;
      observeAppExit(window, flush);
    },
    onError: (e) => reportStoreError("settings", e),
  });
}

let store = liveStore();

// The store as this module was first imported with: nothing pending and no
// debounce in flight. Called from a test's beforeEach, so a save one case
// scheduled and did not flush cannot land during the next one.
export function rebuildSettingsStoreForTests(): void {
  store = liveStore();
}

export const loadSettings = (): Promise<Settings> => store.load();
export const saveSettings = (settings: Settings): void => store.save(settings);
export const flushSettings = (): Promise<void> => store.flush();
export const settingsDeviceOwned = (): Promise<boolean> => store.deviceOwned();

// What a sync pull does to the settings a shell is holding. A shell keeps
// settings.json whole in memory and every save serialises that whole copy, so a
// field another device changed — merged into the file key by key
// (sync/merge/fields.ts) — is undone by the shell's next save unless the copy is
// read back.
//
//   "ignore" — the pull did not touch settings.json.
//   "adopt"  — read it back now.
//   "defer"  — the settings panel is open, so reading back now would type over
//              the value under the user's hands. The read waits for the panel to
//              close. It cannot simply be dropped: that leaves the shell holding
//              the pre-pull copy, which is the clobber this exists to prevent.
export type SettingsPull = "ignore" | "adopt" | "defer";

export function settingsPullAction(paths: readonly string[], panelOpen: boolean): SettingsPull {
  if (!paths.includes(SETTINGS_FILE)) return "ignore";
  return panelOpen ? "defer" : "adopt";
}
