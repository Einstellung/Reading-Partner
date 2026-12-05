import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider, fauxToolCall, type FauxResponseStep } from "@earendil-works/pi-ai/providers/faux";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keptOnStop, replayableHistory } from "../../../src/ai/turn-view/turn-rows";
import { buildCodemodeTool } from "../../../src/legion/codemode";
import { startTurn, stopTurn, textOf } from "../../../src/legion/durable/turn";
import { buildReadingTools } from "../../../src/reading/context";
import { turnEnd } from "../../../src/reading/turn/book-turn-rows";
import { bookThreadKey, bookThreadOrigin, storeBookThreads } from "../../../src/reading/turn/durable-book";
import { openReadingDurable } from "../../../src/reading/turn/durable-runtime";
import { messageToParts, rehydrateMessage } from "../../../src/ui/components/chat/chatParts";
import { parseVisualBody } from "../../../src/visuals/body";
import type { VisualSpec } from "../../../src/visuals/contract";
import { buildRenderVisualTool } from "../../../src/visuals/tool";
import { deferred, testHost } from "../../legion/durable/support/runtime";
import { fileThreadStore, KILL_BOOK as BOOK, seedThreadFile } from "../../reading/turn/support/file-threads";
import { testQuickJsWasm } from "../../support/quickjs";

const DRAFT = { code: "function mount({ root }) { root.textContent = 'Score' }", libraries: [], caption: "Score", summary: "Compare the two scores." };
const PNG = { bytes: new Uint8Array(), width: 680, height: 425 };
const SNAP = { hash: "a".repeat(32), width: PNG.width, height: PNG.height };

const use = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
  fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" });

function sourceFrom(text: string) {
  const match = text.match(/\bvs-[a-f0-9]{32}\b/);
  if (!match) throw new Error(`Expected a source handle in ${text}`);
  return match[0];
}

function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

async function harness(responses: FauxResponseStep[], pauseCheck?: (signal: AbortSignal | undefined) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "durable-visual-"));
  seedThreadFile(root);
  const store = fileThreadStore(root);
  const faux = fauxProvider({ tokensPerSecond: 50_000, models: [{ id: "faux-1", contextWindow: 200_000, maxTokens: 4096 }] });
  faux.setResponses(responses);
  const models = createModels();
  models.setProvider(faux.provider);
  const seen: VisualSpec[] = [];
  const read = buildReadingTools({
    currentFulltext: { version: 1, status: "ok", pages: ["Score 4", "Score 7"], outline: [] },
    materials: [], visualSource: { documentId: "book-revision", title: "Scores.pdf" },
  });
  const render = buildRenderVisualTool({
    threadId: BOOK.threadId,
    precheck: async (spec, options) => {
      seen.push(spec);
      await pauseCheck?.(options?.signal);
      return { ok: true, issues: [], snapshot: PNG };
    },
    saveSnapshot: async () => SNAP,
  });
  const catalog = [...read, render, buildCodemodeTool([...read, render], { runner: "inline", wasm: testQuickJsWasm })];
  let now = 1001;
  const open = () => openReadingDurable({
    catalog, models, host: testHost(root), threads: storeBookThreads(store), watching: () => true,
    openDesk: async () => catalog, now: () => now,
  });
  let durable = await open();
  return {
    seen,
    get runtime() { return durable.runtime; },
    async restart() {
      await durable.runtime.close(ctx);
      durable = await open();
      return durable.recovered;
    },
    async start() {
      now += 100;
      return startTurn(durable.runtime, {
        key: bookThreadKey(BOOK), origin: bookThreadOrigin(BOOK), content: "Show how the scores move.",
        sections: { turn: "Explain the scores." }, tools: catalog.map(({ name }) => name), model: { provider: "faux", modelId: "faux-1" },
      }, ctx);
    },
    async reopened() {
      const next = fileThreadStore(root);
      await next.load(BOOK.home);
      return next.get(BOOK.home, BOOK.threadId)!.messages;
    },
    async close() {
      await durable.runtime.close(ctx);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test("a durable visual receipt lands and reopens, while later model history carries only its summary and sources", async () => {
  let pageRef = "";
  let programRef = "";
  const run = await harness([
    use("read_pages", { from: 1, to: 1 }),
    ({ messages }) => {
      pageRef = sourceFrom(textOf(last(messages)));
      return use("run_code", { code: "const p = await tools.read_pages({from: 2, to: 2}); return {score: Number(p.match(/Score (\\d+)/)[1])}" });
    },
    ({ messages }) => {
      programRef = sourceFrom(textOf(last(messages)));
      return use("render_visual", { ...DRAFT, sourceRefs: [programRef, pageRef] });
    },
    ({ messages }) => {
      expect(textOf(last(messages))).toMatch(/^ready v-[a-f0-9]{32}$/);
      return fauxAssistantMessage("The second score is higher.");
    },
    ({ messages }) => {
      const history = JSON.stringify(messages);
      expect(history).toContain(DRAFT.summary);
      expect(history).toContain("Scores.pdf, p. 1");
      expect(history).toContain("Computed from Scores.pdf, p. 2");
      expect(history).not.toContain(DRAFT.code);
      expect(history).not.toContain("book-revision");
      return use("render_visual", { ...DRAFT, sourceRefs: [pageRef] });
    },
    ({ messages }) => {
      expect(textOf(last(messages))).toContain("host sourceRefs from this turn");
      return fauxAssistantMessage("I can keep the explanation in words.");
    },
  ]);
  try {
    expect(await (await run.start()).settled).toMatchObject({ status: "done" });
    const reply = last(await run.reopened())!;
    const chat = rehydrateMessage(reply);
    const visual = messageToParts(chat).find((part) => part.type === "visual")!;
    expect(visual.body?.snapshot).toEqual(SNAP);
    expect(visual.body?.sources.map((source) => source.ref)).toEqual([programRef, pageRef]);
    expect(visual.body?.spec.data).toEqual([
      { ref: programRef, label: "Computed from Scores.pdf, p. 2", value: { score: 7 } },
      { ref: pageRef, label: "Scores.pdf, p. 1", value: { documentId: "book-revision", revision: "book-revision:1:0", from: 1, to: 1, text: "=== Page 1 === [p.1]\nScore 4" } },
    ]);
    expect(messageToParts(chat).find((part) => part.type === "visual")?.body).toBe(visual.body);
    expect(replayableHistory([chat])[0].text).toContain(DRAFT.summary);
    expect(await (await run.start()).settled).toMatchObject({ status: "done" });
    expect(run.seen).toHaveLength(1);
  } finally {
    await run.close();
  }
});

test("a recovered durable call uses the original turn's published reference", async () => {
  const checking = deferred();
  let checks = 0;
  const run = await harness([
    use("read_pages", { from: 1, to: 1 }),
    ({ messages }) => use("render_visual", { ...DRAFT, sourceRefs: [sourceFrom(textOf(last(messages)))] }),
    ({ messages }) => {
      expect(textOf(last(messages))).toStartWith("ready ");
      return fauxAssistantMessage("The source is still available.");
    },
  ], async (signal) => {
    if (++checks !== 1) return;
    checking.resolve();
    await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
  });
  try {
    const started = await run.start();
    void started.settled.catch(() => {});
    await Promise.race([checking.promise, started.settled.then((result) => { throw new Error(JSON.stringify(result)); })]);
    expect((await run.restart()).map(({ outcome }) => outcome)).toEqual(["in-tool"]);
    const resumed = await run.runtime.harness.waitForTask(started.taskId, ctx);
    expect(resumed.state.outcome).toMatchObject({ status: "completed", result: { status: "done", landed: true } });
    expect(run.seen[0].data).toEqual(run.seen[1].data);
    const row = rehydrateMessage(last(await run.reopened())!);
    expect(messageToParts(row).find((part) => part.type === "visual")?.body?.snapshot).toEqual(SNAP);
  } finally {
    await run.close();
  }
});

test("Stop after ready drops the visual candidate but preserves spoken words", async () => {
  const ready = deferred();
  const run = await harness([
    use("read_pages", { from: 1, to: 1 }),
    ({ messages }) => fauxAssistantMessage([
      { type: "text", text: "The original score is four." },
      fauxToolCall("render_visual", { ...DRAFT, sourceRefs: [sourceFrom(textOf(last(messages)))] }),
    ], { stopReason: "toolUse" }),
    ({ messages }, options) => {
      expect(textOf(last(messages))).toStartWith("ready ");
      ready.resolve();
      return new Promise((resolve) => options?.signal?.addEventListener("abort", () => resolve(fauxAssistantMessage("", { stopReason: "aborted" }))));
    },
  ]);
  try {
    const started = await run.start();
    await Promise.race([ready.promise, started.settled.then((result) => { throw new Error(JSON.stringify(result)); })]);
    await stopTurn(run.runtime, started.conversation, ctx);
    expect((await started.settled)?.status).toBe("unanswered");
    const rows = await run.reopened();
    expect(last(rows)?.text).toBe("The original score is four.");
    expect(JSON.stringify(rows)).not.toContain('"kind":"visual"');
  } finally {
    await run.close();
  }
});

test("unsupported visual bodies fall back to the receipt summary and never replay their code", () => {
  const link = { id: `v-${"a".repeat(32)}`, kind: "visual" as const, runtime: 999, spec: DRAFT, sources: null, libVersions: {} };
  const tool = { name: "render_visual", label: "Checking", state: "done" as const, receipt: { label: "Interactive graphic", summary: DRAFT.summary, link } };
  const row = { role: "ai" as const, ts: 1, text: "Words", tools: [tool] };
  expect(parseVisualBody(link)).toBeNull();
  expect(messageToParts(row)[1]).toEqual({ type: "visual", id: link.id, body: null, summary: DRAFT.summary });
  expect(replayableHistory([row])[0].text).toBe(`Words\n\n[Interactive graphic] ${DRAFT.summary}`);
  expect(keptOnStop(row)).toEqual({ text: "Words", trace: null });
  expect(turnEnd({ status: "unanswered", reason: "aborted", landed: true }, [row], undefined).rows[0].tools).toEqual([]);
});
