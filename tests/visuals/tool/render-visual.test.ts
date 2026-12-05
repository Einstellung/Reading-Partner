import type { JsonValue } from "@earendil-works/chord/json";
import { expect, test } from "bun:test";
import { buildCodemodeTool } from "../../../src/legion/codemode";
import type { ToolResult, TurnToolCall } from "../../../src/legion/durable/contract";
import { buildReadingTools } from "../../../src/reading/context";
import { parseVisualBody } from "../../../src/visuals/body";
import { VISUAL_MAX_REVISIONS, type PrecheckIssue, type VisualSpec } from "../../../src/visuals/contract";
import { issueVisualSource } from "../../../src/visuals/sources";
import { saveVisualSnapshot } from "../../../src/visuals/store";
import { buildRenderVisualTool } from "../../../src/visuals/tool";
import { testQuickJsWasm } from "../../support/quickjs";
import { deferred } from "../../legion/durable/support/runtime";

const DRAFT = { code: "function mount({ root }) { root.textContent = 'Score' }", libraries: [], caption: "Score", summary: "The score changes." };
const SNAP = { hash: "a".repeat(32), width: 1, height: 1 };
const PNG = { bytes: Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nX8AAAAASUVORK5CYII=", "base64")), width: 1, height: 1 };

function turn(turnId = crypto.randomUUID()) {
  const state = new Map<string, JsonValue>();
  return (id: string, signal?: AbortSignal): TurnToolCall => ({
    id,
    turn: turnId,
    signal,
    async update(key, change) {
      signal?.throwIfAborted();
      const { state: next, result } = change(structuredClone(state.get(key)));
      state.set(key, structuredClone(next));
      return result;
    },
  });
}

function ref(text: string): string {
  return text.match(/\bvs-[a-f0-9]{32}\b/)?.[0] ?? "missing";
}

async function example(call: TurnToolCall, value: JsonValue = { score: 4 }) {
  return ref(await issueVisualSource(call, "Example — program output", value));
}

test("the host snapshots the known references in order and replays a ready call under the same id", async () => {
  const call = turn();
  const first = await example(call("program-one"), { score: 4 });
  const second = await example(call("program-two"), { score: 9 });
  const checked: VisualSpec[] = [];
  let saves = 0;
  const tool = buildRenderVisualTool({
    threadId: "reading-thread",
    precheck: async (spec) => {
      checked.push(spec);
      return { ok: true, issues: [], snapshot: PNG };
    },
    saveSnapshot: async () => { saves++; return SNAP; },
  });
  const args = { ...DRAFT, libraries: ["d3"], sourceRefs: [second, first] };
  const result = await tool.execute(args, call("render-one")) as ToolResult;
  const body = parseVisualBody(result.receipt?.link)!;
  const label = "Example — program output";
  expect(result.text).toBe(`ready ${body.id}`);
  expect(result.receipt?.summary).toBe(DRAFT.summary);
  expect(body.spec.data).toEqual([{ ref: second, label, value: { score: 9 } }, { ref: first, label, value: { score: 4 } }]);
  expect(body.libVersions).toEqual({ d3: "7.9.2" });
  expect(body.snapshot).toEqual(SNAP);
  expect(parseVisualBody({ ...body, libVersions: { d3: "7.9.1" } })).toBeNull();
  expect(parseVisualBody({ ...body, spec: { ...body.spec, code: "é".repeat(16_385) } })).toBeNull();
  const large = [{ ref: second, label, value: "x".repeat(16_384) }, { ref: first, label, value: { score: 4 } }];
  expect(parseVisualBody({ ...body, spec: { ...body.spec, data: large } })).toBeNull();
  expect(await tool.execute(args, call("render-one"))).toEqual(result);
  expect((await tool.execute(args, call("render-two")) as ToolResult).text).toContain("already ready");
  expect({ prechecks: checked.length, saves }).toEqual({ prechecks: 1, saves: 1 });
});

test("validation rejects bytes, libraries, data injection, unknown and cross-turn refs before precheck", async () => {
  for (const [patch, wanted] of [
    [{ code: "é".repeat(16_385) }, "32 KiB"],
    [{ libraries: ["cdn"] }, "libraries"],
    [{ libraries: ["d3", "d3"] }, "unique"],
    [{ data: { score: 100 } }, "Supply host-issued"],
    [{ sourceRefs: [`vs-${"f".repeat(32)}`] }, "from this turn"],
  ] as const) {
    const call = turn();
    const source = await example(call("program"));
    const tool = buildRenderVisualTool({ threadId: "thread", precheck: async () => { throw new Error("unexpected precheck"); } });
    const result = await tool.execute({ ...DRAFT, sourceRefs: [source], ...patch }, call("render")) as ToolResult;
    expect(result.text).toContain(wanted);
    expect(result.receipt).toBeNull();
  }

  const old = await example(turn()("program"));
  const call = turn();
  const data = await Promise.all([example(call("one"), "é".repeat(4096)), example(call("two"), "é".repeat(4096))]);
  const tool = buildRenderVisualTool({ threadId: "thread", precheck: async () => { throw new Error("unexpected precheck"); } });
  expect((await tool.execute({ ...DRAFT, sourceRefs: [old] }, call("a")) as ToolResult).text).toContain("from this turn");
  expect((await tool.execute({ ...DRAFT, sourceRefs: data }, call("b")) as ToolResult).text).toContain("16 KiB");
  expect(await issueVisualSource(call("big"), "Example", "é".repeat(10_000))).toContain("exceeds 16 KiB");
});

test("precheck gives an actionable diagnostic and stops after the initial draft plus two revisions", async () => {
  const call = turn();
  const source = await example(call("program"));
  const issues: PrecheckIssue[] = [{ code: "out-of-bounds", message: "Move the label inward.", viewport: { width: 320, theme: "dark" }, element: "#score", line: 8, overflow: 6 }];
  let checks = 0;
  const tool = buildRenderVisualTool({
    threadId: "thread",
    precheck: async () => { checks++; return { ok: false, issues }; },
    saveSnapshot: async () => { throw new Error("unexpected write"); },
  });
  const attempts = await Promise.all(Array.from({ length: 5 }, (_, i) => tool.execute({ ...DRAFT, sourceRefs: [source] }, call(`r-${i}`)))) as ToolResult[];
  expect(checks).toBe(1 + VISUAL_MAX_REVISIONS);
  expect(attempts[0].text).toContain("320px dark, #score, line 8, 6px overflow");
  expect(attempts[0].text).toContain("2 revisions left");
  expect(attempts[1].text).toContain("1 revision left");
  expect(attempts[2].text).toContain("could not be shown");
  expect(attempts[3].text).not.toContain("Precheck failed");
  expect(attempts.every((result) => result.receipt === null)).toBe(true);
});

test("an incomplete capture, a deadline and cancellation leave no ready candidate", async () => {
  const call = turn();
  const source = await example(call("program"));
  const args = { ...DRAFT, sourceRefs: [source] };
  const noCapture = buildRenderVisualTool({ threadId: "thread", precheck: async () => ({ ok: true, issues: [] }) });
  expect((await noCapture.execute(args, call("capture")) as ToolResult).text).toContain("could not capture the first frame");
  const waiting = deferred();
  const never = buildRenderVisualTool({
    threadId: "thread", budgetMs: 15,
    precheck: async (_spec, options) => {
      options!.signal!.addEventListener("abort", () => waiting.resolve());
      return new Promise(() => {});
    },
  });
  expect((await never.execute(args, call("time")) as ToolResult).text).toContain("exceeded 15 ms");
  await waiting.promise;

  const running = deferred();
  const controller = new AbortController();
  let precheckSignal: AbortSignal | undefined;
  const tool = buildRenderVisualTool({
    threadId: "thread",
    precheck: async (_spec, options) => {
      precheckSignal = options?.signal;
      running.resolve();
      return new Promise(() => {});
    },
  });
  const job = tool.execute(args, call("cancel", controller.signal));
  await running.promise;
  controller.abort(new Error("Stopped"));
  await expect(job).rejects.toThrow("Stopped");
  expect(precheckSignal?.aborted).toBe(true);
});

test("read_pages and run_code publish actual scoped values and mark synthetic program output as an example", async () => {
  const call = turn();
  const [read] = buildReadingTools({
    currentFulltext: { version: 1, status: "ok", pages: ["The score is 4.", "The score is 7."], outline: [] },
    materials: [], visualSource: { documentId: "book-bytes", title: "Scores.pdf" },
  });
  const visual = buildRenderVisualTool({ threadId: "thread" });
  const lookup = { ...read, name: "count_scores", label: () => "Counted scores", source: undefined, execute: async () => "2" };
  const program = buildCodemodeTool([read, lookup, visual], { wasm: testQuickJsWasm, runner: "inline" });
  const rawPageText = await read.execute({ from: 1, to: 1 }) as string;
  const direct = await read.execute({ from: 1, to: 1 }, call("read")) as string;
  const outOfRange = await read.execute({ from: 5, to: 9 }, call("empty")) as string;
  expect(direct).toContain(rawPageText);
  expect(direct).toContain("Scores.pdf, p. 1");
  expect(ref(direct)).not.toBe("missing");
  expect(ref(outOfRange)).toBe("missing");

  const computed = await program.execute({ code: "const page = await tools.read_pages({ from: 1, to: 1 }); return Number(page.match(/score is (\\d+)/)[1]);" }, call("computed")) as string;
  const multi = await program.execute({ code: "const first = await tools.read_pages({from: 1, to: 1}); const second = await tools.read_pages({from: 2, to: 2}); const count = await tools.count_scores({from: 1, to: 2}); return {first, second, count};" }, call("multi")) as string;
  const illustrative = await program.execute({ code: "return [1, 2, 3]" }, call("example")) as string;
  const printed = await program.execute({ code: "text(4)" }, call("printed")) as string;
  expect(computed).toContain("Returned: 4");
  expect(computed).toContain("Computed from Scores.pdf, p. 1");
  expect(multi).toContain("Computed from Counted scores; Scores.pdf, p. 1; Scores.pdf, p. 2");
  expect(illustrative).toContain("Example — program output");
  expect(printed).toBe("4");
});

test("staging and repeated content hashes keep one PNG in the data range", async () => {
  const files = new Map<string, Uint8Array>();
  const writes: string[] = [];
  const io = {
    exists: async (p: string) => files.has(p),
    mkdirp: async () => {},
    writeBytes: async (p: string, bytes: Uint8Array) => { writes.push(p); files.set(p, bytes); },
    rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
    remove: async (p: string) => { files.delete(p); },
  };
  const [first, second] = await Promise.all([saveVisualSnapshot(PNG, io), saveVisualSnapshot(PNG, io)]);
  expect(first).toEqual(second);
  expect(await saveVisualSnapshot(PNG, io)).toEqual(first);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toEndWith(".tmp");
  expect([...files]).toEqual([[`visuals/${first.hash}.png`, PNG.bytes]]);
});
