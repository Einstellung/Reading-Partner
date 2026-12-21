// The reading side of the durable runtime end to end, on the faux provider and
// the bun:sqlite stand-in (reading/turn/durable-runtime.ts): a book turn lands
// in its thread file and says it settled; the steers a recovery withdrew go
// into the file; the catalog covers what the desks mount.

import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider, fauxText } from "@earendil-works/pi-ai/providers/faux";
import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTool } from "../../../src/legion/durable/contract";
import { startTurn } from "../../../src/legion/durable/turn";
import { bookThreadKey, bookThreadOrigin, type BookOrigin } from "../../../src/reading/turn/durable-book";
import {
  createReadingDurableSlot,
  landWithdrawnSteers,
  openReadingDurable,
  type ReadingDurable,
  type SettledEvent,
} from "../../../src/reading/turn/durable-runtime";
import { deliverPlaceBell } from "../../../src/reading/turn/place-bell";
import { appToolCatalog } from "../../../src/ui/components/common/durable-catalog";
import type { DurableHost } from "../../../src/legion/durable/harness";
import {
  durableSqliteSize,
  openDurableSqlite,
  removeDurableSqlite,
  type HostCall,
} from "../../../src/platform/app/durable-sqlite";
import { testHost } from "../../legion/durable/support/runtime";
import { bunSqliteHost } from "../../platform/app/durable-sqlite-host";
import { fakeThreads } from "./support/durable-threads";

const BOOK: BookOrigin = { place: "book", bookId: "b1", threadId: "t1", home: "b1" };

function fauxModels(texts: string[]) {
  const faux = fauxProvider({
    tokensPerSecond: 5000,
    tokenSize: { min: 1, max: 2 },
    models: [{ id: "faux-1", contextWindow: 200_000, maxTokens: 4096 }],
  });
  faux.setResponses(texts.map((text) => fauxAssistantMessage(fauxText(text))));
  const models = createModels();
  models.setProvider(faux.provider);
  return models;
}

const lookup = {
  name: "lookup",
  label: () => "Looking it up",
  effect: "read",
  replay: "safe",
  description: "Look something up",
  parameters: { type: "object", properties: {} },
  execute: async () => "found",
} as unknown as AgentTool;

test("a book turn lands in its thread file and says the conversation is free", async () => {
  const { threads, messages } = fakeThreads([
    { role: "user", ts: 10, text: "Earlier question" },
    { role: "ai", ts: 11, text: "Earlier answer" },
    { role: "user", ts: 1000, text: "What moves the tides?" },
  ]);
  const cards: number[] = [];
  const durable = await openReadingDurable({
    catalog: [lookup],
    host: testHost(mkdtempSync(join(tmpdir(), "reading-durable-"))),
    models: fauxModels(["The moon."]),
    threads,
    card: async (_origin, ts) => {
      cards.push(ts);
    },
    openDesk: async () => [lookup],
    now: () => 1000,
  });
  expect(durable.recovered).toEqual([]);
  const settled: SettledEvent[] = [];
  durable.onTurnSettled((event) => settled.push(event));
  const turn = await startTurn(
    durable.runtime,
    {
      key: bookThreadKey(BOOK),
      origin: bookThreadOrigin(BOOK),
      content: "What moves the tides?",
      sections: { turn: "You are a reading partner." },
      tools: ["lookup"],
      model: { provider: "faux", modelId: "faux-1" },
      excludeTs: 1000,
    },
    ctx,
  );
  expect((await turn.settled)?.landed).toBe(true);
  expect(messages.map((m) => [m.role, m.ts, m.text])).toEqual([
    ["user", 10, "Earlier question"],
    ["ai", 11, "Earlier answer"],
    ["user", 1000, "What moves the tides?"],
    ["ai", 1001, "The moon."],
  ]);
  expect(cards).toEqual([1001]);
  expect(settled.map((e) => [e.origin.place, e.result.status, e.result.landed])).toEqual([["book", "done", true]]);
  await durable.runtime.close(ctx);
});

test("the steers a recovery withdrew go into the thread file once, at the moment they were said", async () => {
  const { threads, messages, log } = fakeThreads([{ role: "user", ts: 7000, text: "Already there" }]);
  const durable = await openReadingDurable({
    catalog: [lookup],
    host: testHost(mkdtempSync(join(tmpdir(), "reading-durable-"))),
    models: fauxModels([]),
    threads,
    openDesk: async () => [lookup],
  });
  const conversation = await durable.runtime.conversationFor(bookThreadKey(BOOK), bookThreadOrigin(BOOK), ctx);
  await landWithdrawnSteers(
    durable.runtime,
    [
      {
        conversationId: conversation.id,
        submission: 1 as never,
        outcome: "mid-text",
        steers: [
          { ts: 7000, text: "Already there" },
          { ts: 8000, text: "Shorter please" },
          { text: "No timestamp" },
        ],
      },
    ],
    threads,
    () => 9000,
    ctx,
  );
  expect(messages.map((m) => [m.ts, m.text])).toEqual([
    [7000, "Already there"],
    [8000, "Shorter please"],
    [9000, "No timestamp"],
  ]);
  expect(log).toEqual(["append:user:8000", "append:user:9000", "flush"]);
  await durable.runtime.close(ctx);
});

test("the catalog holds every tool once, the research sub-agent with its real description", () => {
  const catalog = appToolCatalog();
  const names = catalog.map((t) => t.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.length).toBeGreaterThan(40);
  expect(catalog.find((t) => t.name === "research_literature")?.description.length).toBeGreaterThan(20);
  expect(names).toContain("read_pages");
  expect(names).toContain("observation_search");
});

test("reading durable slot wraps failures, deduplicates retries, and recovers", async () => {
  const slot = createReadingDurableSlot(async () => {
    throw "database is locked";
  });
  expect(slot.get()).toBeUndefined();

  const first = slot.start(() => []);
  await expect(first).rejects.toThrow("the turn runtime could not start (database is locked)");

  let attempts = 0;
  let release!: (value: ReadingDurable) => void;
  const fake = {} as ReadingDurable;
  const recovering = createReadingDurableSlot(async () => {
    attempts += 1;
    if (attempts === 1) throw "database is locked";
    return new Promise<ReadingDurable>((resolve) => {
      release = resolve;
    });
  });

  await expect(recovering.start(() => [])).rejects.toThrow("the turn runtime could not start (database is locked)");
  const retryA = recovering.get()!;
  const retryB = recovering.get()!;
  expect(retryA).toBe(retryB);
  await Promise.resolve();
  expect(attempts).toBe(2);
  release(fake);
  expect(await retryA).toBe(fake);
  expect(attempts).toBe(2);

  let catalogCalls = 0;
  const syncThrow = createReadingDurableSlot(async () => fake);
  await expect(
    syncThrow.start(() => {
      catalogCalls += 1;
      if (catalogCalls === 1) throw new Error("catalog boom");
      return [];
    }),
  ).rejects.toThrow("the turn runtime could not start (catalog boom)");
  expect(await syncThrow.get()).toBe(fake);
  expect(catalogCalls).toBe(2);
});

test("a runtime whose Session failed is let go: the next get() opens a new one and the old one is closed", async () => {
  let reports: ((report: unknown) => void)[] = [];
  const closed: number[] = [];
  const runtimes = [1, 2].map(
    (n) => ({ runtime: { close: async () => void closed.push(n) } }) as unknown as ReadingDurable,
  );
  let opened = 0;
  const slot = createReadingDurableSlot(async (options) => {
    reports.push(options.onReport!);
    return runtimes[opened++]!;
  });
  const first = await slot.start(() => []);
  expect(first).toBe(runtimes[0]!);
  // A faulted task or a throwing listener leaves the runtime in place.
  reports[0]!({ kind: "task_faulted", error: new Error("a tool threw") });
  expect(await slot.get()).toBe(first);
  expect(opened).toBe(1);

  reports[0]!({ kind: "storage_failed", error: new Error("database is locked") });
  const second = await slot.get();
  expect(second).toBe(runtimes[1]!);
  expect(opened).toBe(2);
  expect(closed).toEqual([1]);
  // The dead runtime saying it again changes nothing.
  reports[0]!({ kind: "storage_failed", error: new Error("database is locked") });
  expect(await slot.get()).toBe(second);
  reports = [];
});

test("a runtime whose storage failed mid-open is not handed out", async () => {
  let opened = 0;
  const fake = { runtime: { close: async () => {} } } as unknown as ReadingDurable;
  const slot = createReadingDurableSlot(async (options) => {
    opened += 1;
    if (opened === 1) options.onReport!({ kind: "storage_failed", error: new Error("disk I/O error") });
    return fake;
  });
  await expect(slot.start(() => [])).rejects.toThrow("the turn runtime could not start");
  expect(await slot.get()).toBe(fake);
  expect(opened).toBe(2);
});

/** The test host with a switch: broken, every statement fails the way a locked or vanished database does. */
function breakableHost(root: string): { host: DurableHost; broken: { on: boolean } } {
  const call = bunSqliteHost(root);
  const broken = { on: false };
  const guarded: HostCall = async (command, args) => {
    if (broken.on && command !== "durable_sqlite_open" && command !== "durable_sqlite_close") {
      throw new Error("database is locked");
    }
    return call(command, args);
  };
  return {
    broken,
    host: {
      open: (path) => openDurableSqlite(path, guarded),
      remove: (path) => removeDurableSqlite(path, guarded),
      size: (path) => durableSqliteSize(path, guarded),
      list: async (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : []),
    },
  };
}

test("after a storage failure kills the runtime's Session, the slot's next runtime answers the turn", async () => {
  const { host, broken } = breakableHost(mkdtempSync(join(tmpdir(), "reading-durable-")));
  const { threads, messages } = fakeThreads([{ role: "user", ts: 1000, text: "What moves the tides?" }]);
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const slot = createReadingDurableSlot((options) =>
      openReadingDurable({
        ...options,
        host,
        models: fauxModels(["The moon."]),
        threads,
        openDesk: async () => [lookup],
        now: () => 1000,
      }),
    );
    const request = {
      key: bookThreadKey(BOOK),
      origin: bookThreadOrigin(BOOK),
      content: "What moves the tides?",
      sections: { turn: "You are a reading partner." },
      tools: ["lookup"],
      model: { provider: "faux", modelId: "faux-1" },
      excludeTs: 1000,
    };
    const first = await slot.start(() => [lookup]);
    broken.on = true;
    await expect(startTurn(first.runtime, request, ctx)).rejects.toThrow();
    broken.on = false;
    // The old runtime refuses everything from now on, as pi-durable says it will.
    await expect(startTurn(first.runtime, request, ctx)).rejects.toThrow();

    const second = await slot.get()!;
    expect(second).not.toBe(first);
    const turn = await startTurn(second.runtime, request, ctx);
    expect((await turn.settled)?.landed).toBe(true);
    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "What moves the tides?"],
      ["ai", "The moon."],
    ]);
    await second.runtime.close(ctx);
  } finally {
    warn.mockRestore();
  }
});

test("deliverPlaceBell reports a failed outcome when the runtime rejects", async () => {
  const outcome = await deliverPlaceBell(
    {
      origin: { place: "door", date: "2026-12-20" },
      settings: {} as never,
      bell: "bell",
      bellId: "bell-1",
    },
    {
      key: "door:2026-12-20:d1",
      origin: { place: "door", date: "2026-12-20", threadId: "d1" },
      address: { key: "conversation-2026-12-20", threadId: "d1" },
      assemble: async () => null,
      watching: () => false,
    },
    {
      durable: () => Promise.reject(new Error("the turn runtime could not start (database is locked)")),
      threads: fakeThreads([]).threads,
      session: () => undefined,
      now: Date.now,
    },
  );
  expect(outcome).toEqual({
    status: "failed",
    reason: "the turn runtime could not start (database is locked)",
  });
});
