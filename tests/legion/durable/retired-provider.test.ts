// A device database whose conversations ran on the Claude subscription sign-in
// (provider "anthropic"), opened by a build that has no such provider: the
// conversation opens, the next turn runs on another provider with the old
// exchange in its context, and a turn killed on the old one ends without a
// call. Run: bun test.

import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppModels } from "../../../src/ai/durable-models";
import { recoverBeforeResume } from "../../../src/legion/durable/recover";
import { startTurn } from "../../../src/legion/durable/turn";
import { KEY, ORIGIN, openTestRuntime, readerTurn } from "./support/runtime";
import { viewState } from "./support/view-state";

const CLAUDE = { model: { provider: "anthropic", modelId: "faux-1" } };

test("a conversation that ran on anthropic opens and goes on with another provider", async () => {
  const root = mkdtempSync(join(tmpdir(), "retired-provider-"));
  const before = await openTestRuntime({
    root,
    provider: "anthropic",
    responses: [
      fauxAssistantMessage([fauxToolCall("lookup", { query: "tides" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("The tides follow the moon.")),
    ],
  });
  const first = await startTurn(before.runtime, readerTurn(before, "Explain the tides.", 1000, CLAUDE), ctx);
  expect(await first.settled).toEqual({ status: "done", landed: true });
  await before.runtime.close(ctx);

  // Only the "faux" provider from here on: nothing answers to "anthropic".
  const after = await openTestRuntime({ root, responses: [fauxAssistantMessage(fauxText("Twice a day."))] });
  expect(await recoverBeforeResume(after.runtime, ctx)).toEqual([]);
  const conversation = await after.runtime.conversationFor(KEY, ORIGIN, ctx);
  expect(conversation.id).toBe(first.conversation.id);
  expect(JSON.stringify((await viewState(conversation, ctx)).value.entries)).toContain("The tides follow the moon.");

  const second = await startTurn(after.runtime, readerTurn(after, "How often?", 2000), ctx);
  expect(await second.settled).toEqual({ status: "done", landed: true });
  expect(after.requests[0]).toEqual(
    expect.arrayContaining(["user:Explain the tides.", "assistant:The tides follow the moon.", "user:How often?"]),
  );
  expect(after.file.rows().map((r) => r.text)).toEqual(expect.arrayContaining(["Twice a day."]));
  await after.runtime.close(ctx);
});

test("a turn killed in a tool on anthropic ends without a call, and the next one runs", async () => {
  const root = mkdtempSync(join(tmpdir(), "retired-provider-"));
  const child = Bun.spawn(["bun", join(import.meta.dir, "crash-child.ts"), "anthropic", root], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  try {
    const decoder = new TextDecoder();
    const reader = child.stdout.getReader();
    let out = "";
    while (!out.includes("ARMED")) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`child exited before arming: ${out}`);
      out += decoder.decode(value);
    }
  } finally {
    child.kill("SIGKILL");
    await child.exited;
  }

  // The models the app really has.
  const resumed = await openTestRuntime({ root, responses: [], models: createAppModels() });
  expect((await recoverBeforeResume(resumed.runtime, ctx)).map((r) => r.outcome)).toEqual(["in-tool"]);
  const until = Date.now() + 15_000;
  while ((await resumed.runtime.harness.inspect(ctx)).tasks.length > 0) {
    if (Date.now() > until) throw new Error("tasks still live");
    await new Promise((r) => setTimeout(r, 10));
  }
  // What was said before the kill landed; nothing after it was asked.
  expect(resumed.recorded).toBe(0);
  expect(resumed.file.rows().filter((r) => r.role === "assistant" && r.text !== "")).toEqual([]);
  await resumed.runtime.close(ctx);

  const next = await openTestRuntime({ root, responses: [fauxAssistantMessage(fauxText("The moon."))] });
  await recoverBeforeResume(next.runtime, ctx);
  const turn = await startTurn(next.runtime, readerTurn(next, "Again: the tides?", 3000), ctx);
  expect(await turn.settled).toEqual({ status: "done", landed: true });
  expect(next.requests).toHaveLength(1);
  await next.runtime.close(ctx);
}, 30_000);
