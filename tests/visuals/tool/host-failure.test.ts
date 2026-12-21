import type { JsonValue } from "@earendil-works/chord/json";
import { expect, test } from "bun:test";
import type { ToolResult, TurnToolCall } from "../../../src/legion/durable/contract";
import { VISUAL_MAX_REVISIONS, type PrecheckIssue, type PrecheckResult } from "../../../src/visuals/contract";
import { createVisualBudget } from "../../../src/visuals/frame/budget";
import { livePrecheck } from "../../../src/visuals/precheck";
import { issueVisualSource } from "../../../src/visuals/sources";
import { buildRenderVisualTool } from "../../../src/visuals/tool";

const DRAFT = { code: "function mount({ root }) { root.textContent = 'Score' }", libraries: [], caption: "Score", summary: "The score changes." };
const SNAP = { hash: "a".repeat(32), width: 1, height: 1 };
const PNG = { bytes: new Uint8Array([1]), width: 1, height: 1 };
const RETRY = "Call render_visual again with the same code.";
const TIMEOUT: PrecheckIssue = { code: "timeout", message: "Visual precheck exceeded its 6000 ms budget.", viewport: { width: 680, theme: "light" }, at: "mount" };
const PASS: PrecheckResult = { ok: true, issues: [], snapshot: PNG };

function turn() {
  const turnId = crypto.randomUUID();
  const state = new Map<string, JsonValue>();
  return (id: string): TurnToolCall => ({
    id,
    turn: turnId,
    signal: undefined,
    async update(key, change) {
      const { state: next, result } = change(structuredClone(state.get(key)));
      state.set(key, structuredClone(next));
      return result;
    },
  });
}

async function draft(call: (id: string) => TurnToolCall) {
  const text = await issueVisualSource(call("program"), "Example — program output", { score: 4 });
  return { ...DRAFT, sourceRefs: [text.match(/\bvs-[a-f0-9]{32}\b/)![0]] };
}

async function sequence(tool: ReturnType<typeof buildRenderVisualTool>, args: object, call: (id: string) => TurnToolCall, count: number) {
  const results: ToolResult[] = [];
  for (let i = 0; i < count; i++) results.push(await tool.execute(args as Record<string, unknown>, call(`render-${i}`)) as ToolResult);
  return results;
}

test("three host timeouts in a turn do not stop a later passing draft", async () => {
  const call = turn();
  const args = await draft(call);
  const outcomes: PrecheckResult[] = [{ ok: false, issues: [TIMEOUT] }, { ok: false, issues: [TIMEOUT] }, { ok: false, issues: [TIMEOUT] }, PASS];
  const tool = buildRenderVisualTool({ threadId: "thread", precheck: async () => outcomes.shift()!, saveSnapshot: async () => SNAP });
  const results = await sequence(tool, args, call, 4);
  expect(results.slice(0, 3).map((result) => result.text.includes(RETRY))).toEqual([true, true, true]);
  expect(results[0].text).toContain("timeout (680px light, mount)");
  expect(results[0].text).not.toContain("revision");
  expect(results[2].text).toContain(`${VISUAL_MAX_REVISIONS} revisions left`);
  expect(results.some((result) => result.text.includes("Correct the draft"))).toBe(false);
  expect(results[3].text).toStartWith("ready v-");
  expect(results[3].receipt).not.toBeNull();
});

test("the deadline and a failed snapshot save are the host's fault", async () => {
  const call = turn();
  const args = await draft(call);
  let checks = 0;
  let saves = 0;
  const tool = buildRenderVisualTool({
    threadId: "thread", budgetMs: 15,
    precheck: async () => ++checks === 1 ? new Promise<never>(() => {}) : PASS,
    saveSnapshot: async () => { if (++saves === 1) throw new Error("disk full"); return SNAP; },
  });
  const [late, unsaved, saved] = await sequence(tool, args, call, 3);
  expect(late.text).toContain("exceeded 15 ms");
  expect(late.text).toContain(RETRY);
  expect(unsaved.text).toContain("disk full");
  expect(unsaved.text).toContain(RETRY);
  expect(saved.receipt).not.toBeNull();
});

test("a timeout beside a real issue still spends a draft", async () => {
  const call = turn();
  const args = await draft(call);
  const overlap: PrecheckIssue = { code: "overlap", message: "Separate the labels.", viewport: { width: 320, theme: "light" } };
  const tool = buildRenderVisualTool({ threadId: "thread", precheck: async () => ({ ok: false, issues: [overlap, TIMEOUT] }) });
  const [result] = await sequence(tool, args, call, 1);
  expect(result.text).toContain("Precheck failed.");
  expect(result.text).toContain("2 revisions left. Correct the draft");
});

test("the precheck's own timeout reaches the model with where it stopped", async () => {
  const call = turn();
  const args = await draft(call);
  const precheck = livePrecheck({ document: {} as Document, budgetMs: 15, acquireSlot: () => new Promise(() => {}) });
  const tool = buildRenderVisualTool({ threadId: "thread", precheck });
  const [result] = await sequence(tool, args, call, 1);
  expect(result.text).toContain("Precheck did not finish.");
  expect(result.text).toContain("timeout (680px light, waiting for a live frame slot): Visual precheck exceeded its 15 ms budget.");
  expect(result.text).toContain(RETRY);
});

test("going to the background while waiting for a slot is reported as host-unavailable", async () => {
  const call = turn();
  const args = { ...await draft(call), libraries: ["three"] };
  const budget = createVisualBudget(() => () => {});
  // The live frame is still tearing down when the app leaves the foreground.
  budget.add({ webgl: true, mount() {}, pause() {}, unmount: () => new Promise<void>(() => {}) }).visible(true);
  const precheck = livePrecheck({
    document: {} as Document,
    acquireSlot: (request) => {
      const lease = budget.reserve(request);
      queueMicrotask(() => budget.setForeground(false));
      return lease;
    },
  });
  const tool = buildRenderVisualTool({ threadId: "thread", precheck });
  const [result] = await sequence(tool, args, call, 1);
  expect(result.text).toContain("host-unavailable (680px light, waiting for a live frame slot)");
  expect(result.text).not.toContain("runtime-error");
  expect(result.text).toContain(RETRY);
});

test("a host that keeps failing ends with the no-visual instruction", async () => {
  const call = turn();
  const args = await draft(call);
  let checks = 0;
  const tool = buildRenderVisualTool({ threadId: "thread", precheck: async () => { checks++; return { ok: false, issues: [TIMEOUT] }; } });
  const results = await sequence(tool, args, call, 7);
  expect(checks).toBe(2 + 1 + VISUAL_MAX_REVISIONS);
  expect(results[checks - 2].text).toContain("1 revision left");
  expect(results.slice(checks - 1).every((result) => result.text.includes("could not be shown"))).toBe(true);
  expect(results.some((result) => result.text.includes("Correct the draft"))).toBe(false);
  expect(results.every((result) => result.receipt === null)).toBe(true);
});
