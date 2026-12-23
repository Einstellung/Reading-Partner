// Load the scenario this page asked for and put it into the demo AppData
// (docs/platform/726). Only ever reached through boot.ts's dynamic import.

import { emitHostEvent, onDemoFileWrite, putFile, readFile } from "./host";
import { SCENARIO_PARTS, assembleScenario, pickScenarioName, type Scenario } from "./scenario";
import { seedFiles } from "./seed";
import { threadFileKey } from "../platform/app/threads";
import { registerAudiobookDemoHandlers } from "../reading/audiobook";
import {
  answerTradeWarsDemoQa,
  createTradeWarsDemoLecture,
  TRADE_WARS_BOOK_TITLE,
} from "./audiobook-fixture/trade-wars-lecture";

const SCENARIO_KEY = "demo.scenario";

// Every scenario's data files, and every book, found at build time.
const parts = import.meta.glob<unknown>("./scenarios/*/*.json", { import: "default" });
const books = import.meta.glob<string>("./books/*", { query: "?url", import: "default" });
// The page tables of the books a scenario has been reading (reading.json).
const pages = import.meta.glob<unknown>("./pages/*.json", { import: "default" });
// The pictures a scenario's replies drew (ScenarioMessage.pictures).
const pictures = import.meta.glob<string>("./pictures/*", { query: "?url", import: "default" });

async function partsOf(name: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const part of SCENARIO_PARTS) {
    const load = parts[`./scenarios/${name}/${part}.json`];
    if (load) out[part] = await load();
  }
  return out;
}

function remembered(): string | null {
  try {
    return localStorage.getItem(SCENARIO_KEY);
  } catch {
    return null;
  }
}

const keepsVoiceScenarioFile = (path: string) =>
  threadFileKey(path) !== null || /^annotations-[^/]+\.json$/.test(path) || /^box\/[^/]+\.json$/.test(path);

function keepVoiceScenarioConversations() {
  // The device preview has several independent copies of the app in one tab.
  if (window.top !== window) return;
  const key = "demo.conversations.lumen-voice";
  const files = new Map<string, string>();
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "{}") as Record<string, unknown>;
    for (const [path, contents] of Object.entries(saved)) {
      if (!keepsVoiceScenarioFile(path) || typeof contents !== "string") continue;
      files.set(path, contents);
      putFile(path, contents);
    }
  } catch {
    // A browser with storage disabled can still start the scenario.
  }
  onDemoFileWrite((path, contents) => {
    if (!keepsVoiceScenarioFile(path)) return;
    if (contents === null) files.delete(path);
    else files.set(path, contents);
    try {
      sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(files)));
    } catch {
      // Keep the ordinary in-memory AppData available if storage is full.
    }
  });
}

export async function loadDemo(fetchLocal: typeof fetch): Promise<Scenario> {
  const name = pickScenarioName(location.search, remembered());
  const known = new Set(Object.keys(parts).map((p) => p.split("/")[2]));
  const chosen = known.has(name) ? name : "default";
  if (chosen !== name) console.warn(`[demo] no scenario "${name}", showing default`);
  try {
    localStorage.setItem(SCENARIO_KEY, chosen);
  } catch {
    // A page without storage keeps showing whatever the URL names.
  }
  const scenario = assembleScenario(chosen, await partsOf(chosen), await partsOf("default"));

  const bytesOf = async (key: string): Promise<Uint8Array | null> => {
    const url = books[`./books/${key}`];
    if (!url) return null;
    const res = await fetchLocal(await url());
    return new Uint8Array(await res.arrayBuffer());
  };
  const pagesOf = async (key: string): Promise<unknown> => {
    const load = pages[`./pages/${key}.json`];
    return load ? load() : null;
  };
  const picturesOf = async (name: string): Promise<Uint8Array | null> => {
    const url = pictures[`./pictures/${name}`];
    if (!url) return null;
    const res = await fetchLocal(await url());
    return new Uint8Array(await res.arrayBuffer());
  };
  const { defaultModelFor } = await import("../ai/providers");
  const model = defaultModelFor("openai-api") ?? "demo-model";
  for (const file of await seedFiles(scenario, bytesOf, pagesOf, Date.now(), model, picturesOf)) putFile(file.path, file.bytes);

  if (chosen === "lumen-voice") keepVoiceScenarioConversations();

  // pi-durable's SQLite lives in Rust; the demo's runtime keeps its turns in
  // memory instead, gone on reload.
  const { SqliteStorage } = await import("@earendil-works/pi-durable/storage/sqlite");
  const { MemoryStorage } = await import("@earendil-works/pi-durable/storage/memory");
  (SqliteStorage as unknown as { open: () => Promise<unknown> }).open = async () => new MemoryStorage();

  const { installDemoAi } = await import("./ai");
  installDemoAi(scenario.replies);
  registerAudiobookDemoHandlers({
    async createLecture(input) {
      return input.bookTitle === TRADE_WARS_BOOK_TITLE || chosen === "audiobook"
        ? createTradeWarsDemoLecture(input.bookId)
        : null;
    },
    async answerQa(input) {
      // The real path asks the model whether the reader is closing the
      // question (reading/audiobook/qa.ts); the demo has no model, so a plain
      // acknowledgement stands in for that judgement.
      if (/^(?:ok|okay|好的?|行|懂了|我懂了|明白了?|知道了|清楚了|继续|接着讲|got it|understood)[，,。.!！\s]*(?:我懂了|明白了|继续讲?|谢谢)?[。.!！]?$/i.test(input.question.trim())) {
        return { answer: "", resume: true };
      }
      return answerTradeWarsDemoQa(input.question, input.act.index);
    },
    async summarizeQa(input) {
      return answerTradeWarsDemoQa(input.question, 0).summary;
    },
  });
  const { installDemoVoice } = await import("./voice");
  installDemoVoice(scenario.voice);
  const { installDemoUpdate, wantsDemoUpdate } = await import("./update");
  if (wantsDemoUpdate(location.search)) await installDemoUpdate();

  // For a person or an agent at the console: which scenario this is, and the
  // files the app has written, so a state made by hand (a mark, a box item) can
  // be copied back into a scenario file.
  (window as unknown as { __demo: unknown }).__demo = {
    scenario: chosen,
    read: (path: string) => {
      const bytes = readFile(path);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    emit: emitHostEvent,
  };
  console.info(`[demo] scenario "${chosen}" loaded`);
  return scenario;
}
