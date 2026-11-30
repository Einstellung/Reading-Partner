// What a failed dream or distillation pass sends to the backend
// (docs/platform/723): dreamFailureReport in src/memory/dream/run.ts and
// distillFailureReport in src/memory/observations/distill.ts. Codes, names and
// numbers; never the message. Run: bun test.

import { expect, test } from "bun:test";
import { ModelCallError } from "../../src/ai/providers";
import { dreamFailureReport, runDream, type DreamStore } from "../../src/memory/dream/run";
import { distillFailureReport } from "../../src/memory/observations/distill";
import { observation, statement } from "../support/memory-fixtures";

const AT = 1_764_400_000_000;
const MODEL = { providerId: "anthropic-api", modelId: "claude-sonnet-5" };
const observations = [
  observation({ id: "m-1111111111111111", created: "2026-08-01" }),
  observation({ id: "m-2222222222222222", created: "2026-08-02" }),
];

const store: DreamStore = {
  async createStatement(input) {
    return statement({ id: "s-new", ...input, contradictedBy: [] });
  },
  async addEvidence() {
    return null;
  },
  async supersede() {
    return null;
  },
  async markSuperseded() {
    return null;
  },
};

test("a dream whose model call threw reports the request stage, its category and status", async () => {
  const result = await runDream(
    { observations, statements: [] },
    async () => {
      throw new ModelCallError('429 {"error":{"message":"Rate limit reached for the reader\'s notes"}}');
    },
    store,
  );
  const report = dreamFailureReport(result, MODEL, AT);
  expect(report).toEqual({
    job: "dream",
    stage: "request",
    code: "rate-limit",
    errorName: "ModelCallError",
    httpStatus: 429,
    provider: "anthropic-api",
    model: "claude-sonnet-5",
    inputChars: result.inputChars,
    occurredAt: AT,
  });
  expect(result.inputChars).toBeGreaterThan(0);
  expect(JSON.stringify(report)).not.toContain("notes");
});

test("a dream whose reply was not an array reports the parse stage and no status", async () => {
  const result = await runDream(
    { observations, statements: [] },
    async () => "Nothing tonight, the reader kept rereading chapter two.",
    store,
  );
  const report = dreamFailureReport(result, MODEL, AT);
  expect(report).toMatchObject({ stage: "parse", code: "parse", errorName: "ReplyParseError", httpStatus: null });
  expect(JSON.stringify(report)).not.toContain("chapter");
});

test("a dream that did not fail reports nothing, and a missing model is sent as nulls", async () => {
  const merged = await runDream({ observations, statements: [] }, async () => "[]", store);
  expect(dreamFailureReport(merged, MODEL, AT)).toBeNull();

  const noProvider = await runDream(
    { observations, statements: [] },
    async () => {
      throw new ModelCallError("no default AI provider configured (Settings)", { terminal: true });
    },
    store,
  );
  expect(dreamFailureReport(noProvider, null, AT)).toMatchObject({
    code: "no-provider",
    provider: null,
    model: null,
  });
});

test("a distillation pass that never reached its run reports setup and what was thrown", () => {
  const report = distillFailureReport({
    stage: "setup",
    error: new TypeError("Load failed"),
    model: null,
    inputChars: null,
    occurredAt: AT,
  });
  expect(report).toEqual({
    job: "distill",
    stage: "setup",
    code: "unknown",
    errorName: "TypeError",
    httpStatus: null,
    provider: null,
    model: null,
    inputChars: null,
    occurredAt: AT,
  });
});

test("a run that did not complete is sorted by its cause, which the event line leaves unknown", () => {
  const report = distillFailureReport({
    stage: "run",
    outcome: "failed",
    cause: { name: "ModelCallError", message: "529 overloaded_error" },
    model: MODEL,
    inputChars: 4096,
    occurredAt: AT,
  });
  expect(report).toMatchObject({
    stage: "run",
    code: "rate-limit",
    errorName: "ModelCallError",
    httpStatus: 529,
    provider: "anthropic-api",
    model: "claude-sonnet-5",
    inputChars: 4096,
  });
});

test("an outcome the model worded sends its category only", () => {
  for (const [outcome, code] of [
    ["refused", "refused"],
    ["out-of-turns", "turn-cap"],
    ["out-of-context", "context"],
    ["no-evidence", "no-evidence"],
  ] as const) {
    const report = distillFailureReport({
      stage: "run",
      outcome,
      cause: { name: "Error", message: "429 the reader said the lesion studies were the point" },
      model: MODEL,
      inputChars: 10,
      occurredAt: AT,
    });
    expect(report.code).toBe(code);
    expect(report.errorName).toBeNull();
    expect(report.httpStatus).toBeNull();
    expect(JSON.stringify(report)).not.toContain("lesion");
  }
});
