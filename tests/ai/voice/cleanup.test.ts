// Unit tests for the cleanup pass (src/ai/voice/cleanup.ts): the system prompt
// and the degrade-to-raw fallback behavior. Glossary building is in
// glossary.test.ts. The model runner is injected. Run: bun test.

import { expect, test } from "bun:test";
import {
  buildCleanupSystemPrompt,
  cleanupTranscript,
  type CleanupModel,
  type CleanupRunner,
} from "../../../src/ai/voice/cleanup";

const model: CleanupModel = { providerId: "anthropic-api", modelId: "claude", reasoning: "low" };

test("buildCleanupSystemPrompt includes the glossary only when present", () => {
  const withG = buildCleanupSystemPrompt("Transformer; BERT");
  expect(withG).toContain("Glossary");
  expect(withG).toContain("Transformer; BERT");
  expect(buildCleanupSystemPrompt("")).not.toContain("Glossary");
});

test("cleanupTranscript returns the cleaned text on success", async () => {
  const run: CleanupRunner = async (_m, _sys, user) => `cleaned: ${user}`;
  expect(await cleanupTranscript("  um hello  ", "", model, run)).toBe("cleaned: um hello");
});

test("cleanupTranscript falls back to the raw transcript when the call fails", async () => {
  const run: CleanupRunner = async () => {
    throw new Error("provider down");
  };
  expect(await cleanupTranscript("  raw words ", "", model, run)).toBe("raw words");
});

test("cleanupTranscript skips the call (returns raw) when there is no model", async () => {
  let called = false;
  const run: CleanupRunner = async () => {
    called = true;
    return "should not run";
  };
  expect(await cleanupTranscript("  raw ", "", null, run)).toBe("raw");
  expect(called).toBe(false);
});

test("cleanupTranscript falls back to raw when the model returns nothing", async () => {
  const run: CleanupRunner = async () => "   ";
  expect(await cleanupTranscript("keep me", "", model, run)).toBe("keep me");
});
