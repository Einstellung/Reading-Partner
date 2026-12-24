// The demo scenarios (docs/platform/726) are data files the app has to read: a
// scenario that no longer parses, or seeds a file the store rejects, would only
// show up as an empty shelf in a browser. Every scenario folder is checked here.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createThreadStore } from "../../src/platform/app/threads";
import { createTopicStore } from "../../src/platform/app/topics";
import { UNSEEN, createBoxStore } from "../../src/box/store";
import type { GuardedRead } from "../../src/platform/app/atomic-fs";
import { SCENARIO_PARTS, assembleScenario, pickScenarioName, replyStep, stepDelayMs } from "../../src/demo/scenario";
import { bookIds, seedFiles } from "../../src/demo/seed";
import { turnPosition } from "../../src/demo/ai";
import { DEFAULT_SETTINGS } from "../../src/platform/app/settings";
import { STATE_FILE, type ViewStateFile } from "../../src/platform/app/storage";
import { fulltextFile } from "../../src/fulltext/store";
import { FULLTEXT_VERSION, type Fulltext } from "../../src/fulltext/types";
import { coverFailurePath, coverRetryDue, parseCoverFailure } from "../../src/reading/covers/cover-cache";
import { PAGINATION_VERSION } from "../../src/reading/epub/paginate";
import { paginationFile, parsePagination } from "../../src/reading/epub/pagination-store";
import { parseRecapCheck, recapFile, recapRevision, validRecap } from "../../src/reading/session/recap";
import { restoreTarget } from "../../src/reading/epub/reader-logic";
import { parseVisualBody } from "../../src/visuals/body";

const ROOT = join(import.meta.dir, "../../src/demo");
const scenarios = readdirSync(join(ROOT, "scenarios"));

function partsOf(name: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const part of SCENARIO_PARTS) {
    const file = join(ROOT, "scenarios", name, `${part}.json`);
    if (existsSync(file)) out[part] = JSON.parse(readFileSync(file, "utf8"));
  }
  return out;
}

const bytesOf = async (key: string) => {
  const file = join(ROOT, "books", key);
  return existsSync(file) ? new Uint8Array(readFileSync(file)) : null;
};

const pagesOf = async (key: string): Promise<unknown> => {
  const file = join(ROOT, "pages", `${key}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};

describe("demo scenarios", () => {
  test("the default carries every part, so any other scenario can leave parts out", () => {
    expect(Object.keys(partsOf("default")).sort()).toEqual([...SCENARIO_PARTS].sort());
  });

  for (const name of scenarios) {
    test(`${name}: seeds files the app's stores read back`, async () => {
      const scenario = assembleScenario(name, partsOf(name), partsOf("default"));
      const files = new Map(
        (await seedFiles(scenario, bytesOf, pagesOf, 1_700_000_000_000, "demo-model")).map((f) => [f.path, f.bytes]),
      );
      const text = (path: string) => {
        const v = files.get(path);
        return v === undefined ? null : typeof v === "string" ? v : new TextDecoder().decode(v);
      };

      const topics = await createTopicStore({
        read: async () => {
          const raw = text("topics.json");
          return (raw ? { status: "ok", value: JSON.parse(raw) } : { status: "missing" }) as GuardedRead<never>;
        },
        write: async () => {},
        newId: () => "x",
        now: () => 1_700_000_000_000,
      }).list();
      expect(topics.map((t) => t.name)).toEqual(scenario.library.topics.map((t) => t.name));

      const library = JSON.parse(text("library.json") ?? "{}") as { books: Record<string, { title: string }> };
      for (const topic of topics) {
        for (const file of topic.files) {
          expect(library.books[file.hash ?? ""]).toBeDefined();
          // A book with bytes is where the topic says it is.
          if (files.has(file.path)) expect((files.get(file.path) as Uint8Array).length).toBeGreaterThan(0);
        }
      }

      const threads = createThreadStore({
        read: async (file) => text(file),
        write: async () => {},
        quarantine: async () => null,
        onCorrupt: (report) => {
          throw new Error(`corrupt ${JSON.stringify(report)}`);
        },
      });
      const ids = await bookIds(scenario, bytesOf);
      for (const book of scenario.library.topics.flatMap((topic) => topic.books)) {
        if (!book.typesetCover || book.format !== "epub") continue;
        const marker = parseCoverFailure(JSON.parse(text(coverFailurePath(ids.get(book.key)!)) ?? "null"));
        expect(coverRetryDue(marker, 1_700_000_000_000)).toBe(false);
      }
      let visualCount = 0;
      for (const [key, entry] of Object.entries(scenario.threads)) {
        const hash = ids.get(key) as string;
        expect(files.has(`threads-${hash}.json`)).toBe(true);
        const loaded = Object.values(await threads.load(hash));
        const book = loaded.find((t) => t.book);
        expect(book?.messages.length ?? 0).toBe(entry.book?.length ?? 0);
        for (const thread of loaded) {
          for (const message of thread.messages) {
            for (const part of message.parts ?? []) {
              if (part.type !== "trace") continue;
              for (const tool of part.tools) {
                if (tool.receipt?.link?.kind === "visual") {
                  expect(parseVisualBody(tool.receipt.link)).not.toBeNull();
                  visualCount++;
                }
              }
            }
          }
        }
      }
      if (name === "visuals") expect(visualCount).toBeGreaterThan(0);
      expect(JSON.parse(text("device.json") ?? "{}").defaultProviderId).toBe("openai-api");
      // Settings the app knows, so a misspelt key cannot fall silently back to a default.
      const settings = JSON.parse(text("settings.json") ?? "{}") as Record<string, unknown>;
      for (const key of Object.keys(settings)) expect(Object.keys(DEFAULT_SETTINGS)).toContain(key);

      const box = createBoxStore({
        list: async () => [...files.keys()].filter((p) => p.startsWith("box/")).map((p) => p.slice(4)),
        read: async (name) => text(`box/${name}`),
        write: async () => {},
      });
      const items = await box.list();
      expect(items.map((i) => i.cover).sort()).toEqual(scenario.box.map((b) => b.cover).sort());
      expect(await box.openCount(UNSEEN)).toBe(scenario.box.filter((b) => (b.state ?? "in-box") === "in-box").length);
      for (const card of scenario.box) {
        if (card.book === undefined || card.annotationId === undefined) continue;
        const bookId = ids.get(card.book)!;
        const markThread = Object.values(await threads.load(bookId)).find((thread) => thread.annotationId === card.annotationId);
        expect(markThread).toBeDefined();
        expect(items.find((item) => item.cover === card.cover)?.origin).toEqual({
          place: "book",
          bookId,
          threadId: markThread!.id,
          annotationId: card.annotationId,
          ...(card.page === undefined ? {} : { page: card.page }),
        });
      }

      // A book read before opens on its page, and Today knows its length.
      const states = (JSON.parse(text(STATE_FILE) ?? '{"states":{}}') as ViewStateFile).states;
      for (const [key, { page, recap }] of Object.entries(scenario.reading)) {
        const bookId = ids.get(key)!;
        const table = parsePagination(JSON.parse(text(paginationFile(bookId)) ?? "null"));
        expect(table).not.toBeNull();
        expect(restoreTarget(table!, states[bookId]).pageIndex).toBe(page - 1);
        if (recap) {
          const check = parseRecapCheck(JSON.parse(text(recapFile(bookId)) ?? "null"));
          const discussion = check && (await threads.load(bookId))[check.threadId];
          expect(discussion && validRecap(check, bookId, recap.locale, await recapRevision(discussion), 1_700_000_000_000)).toMatchObject({
            topic: recap.topic,
          });
          expect(discussion?.annotationId).toBe(recap.annotationId ?? "");
        }
        const fulltext = JSON.parse(text(fulltextFile(bookId)) ?? "null") as Fulltext;
        expect(fulltext.version).toBe(FULLTEXT_VERSION);
        expect(fulltext.paginationVersion).toBe(PAGINATION_VERSION);
        expect(fulltext.status).toBe("ok");
        expect(fulltext.pages.length).toBe(table!.blocks.length);
      }
    });
  }

  // A table cut on another version or another sheet of paper is cut again on
  // open, so the seeded length would be wrong until then: copy a new one out
  // (docs/platform/726, reading.json).
  for (const name of existsSync(join(ROOT, "pages")) ? readdirSync(join(ROOT, "pages")) : []) {
    test(`pages/${name} is a table this build lays pages by`, () => {
      expect(parsePagination(JSON.parse(readFileSync(join(ROOT, "pages", name), "utf8")))).not.toBeNull();
    });
  }
});

describe("demo replies", () => {
  const replies = {
    tokensPerSecond: 40,
    rules: [{ match: "章", steps: [{ tool: "read_pages", args: { from: 1, to: 2 } }, "answer"] }],
    fallback: ["fallback"],
  };

  test("a rule's steps are spent one per model call, and a call past them closes with its text", () => {
    expect(replyStep(replies, "第 4 章", 0)).toEqual({ tool: "read_pages", args: { from: 1, to: 2 } });
    expect(replyStep(replies, "第 4 章", 1)).toBe("answer");
    expect(replyStep(replies, "第 4 章", 5)).toBe("answer");
    expect(replyStep(replies, "hello", 0)).toBe("fallback");
  });

  test("a tool step may say how long the model takes before calling it", () => {
    expect(stepDelayMs("answer")).toBe(0);
    expect(stepDelayMs({ tool: "read_pages", args: {} })).toBe(0);
    expect(stepDelayMs({ tool: "read_pages", args: {}, delayMs: 2500 })).toBe(2500);
    expect(stepDelayMs({ tool: "read_pages", args: {}, delayMs: -5 })).toBe(0);
  });

  test("the step is the number of model messages since the reader's last one", () => {
    const at = turnPosition([
      { role: "user", content: "old" },
      { role: "assistant", content: [] },
      { role: "user", content: [{ type: "text", text: "第 5 章" }] },
      { role: "assistant", content: [] },
      { role: "toolResult", content: [] },
    ]);
    expect(at).toEqual({ userText: "第 5 章", step: 1 });
  });

  test("the URL names the scenario before the remembered one", () => {
    expect(pickScenarioName("?scenario=voice", "default")).toBe("voice");
    expect(pickScenarioName("", "voice")).toBe("voice");
    expect(pickScenarioName("", null)).toBe("default");
  });
});
