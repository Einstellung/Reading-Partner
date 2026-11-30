// Failure reports (src/platform/account/failures.ts): the three conditions, the
// row that goes out, the shapes that keep text out of it, and silent failure.
// Run: bun test.

import { expect, test } from "bun:test";
import {
  failureReportRow,
  sendFailureReport,
  type FailureReport,
  type FailureReportDeps,
} from "../../../src/platform/account/failures";
import type { SessionOutcome } from "../../../src/platform/account/session";
import type { DeviceInfo } from "../../../src/platform/account/supabase";

const ORIGIN = "https://ref.supabase.co";
const TABLE = `${ORIGIN}/rest/v1/failure_reports`;
const AT = Date.UTC(2026, 10, 29, 8, 30);

const DEVICE: DeviceInfo = {
  id: "dev-1",
  platform: "ios",
  osVersion: "18.1",
  model: "iPad14,1",
  appVersion: "0.28.2",
};

const REPORT: FailureReport = {
  job: "distill",
  stage: "run",
  code: "rate-limit",
  errorName: "ModelCallError",
  httpStatus: 529,
  provider: "anthropic",
  model: "claude-sonnet-5",
  inputChars: 12345,
  occurredAt: AT,
};

const SESSION: SessionOutcome = {
  kind: "session",
  session: { accessToken: "acc", refreshToken: "ref", expiresAt: AT + 3_600_000, userId: "user-1" },
};

function harness(over: Partial<FailureReportDeps> = {}, status = 201) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let sessionAsked = 0;
  const deps: FailureReportDeps = {
    backend: { url: ORIGIN, key: "pk" },
    consent: async () => true,
    session: async () => {
      sessionAsked++;
      return SESSION;
    },
    deviceInfo: async () => DEVICE,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return new Response(null, { status });
    },
    ...over,
  };
  return { deps, calls, sessionAsked: () => sessionAsked };
}

test("a report goes to the table as one row, with the session and no user id", async () => {
  const h = harness();
  expect(await sendFailureReport(REPORT, h.deps)).toBe(true);
  expect(h.calls).toHaveLength(1);
  const [call] = h.calls;
  expect(call.url).toBe(TABLE);
  expect(call.init.method).toBe("POST");
  const headers = call.init.headers as Record<string, string>;
  expect(headers.apikey).toBe("pk");
  expect(headers.Authorization).toBe("Bearer acc");
  expect(headers.Prefer).toBe("return=minimal");
  expect(JSON.parse(call.init.body as string)).toEqual({
    device_id: "dev-1",
    job: "distill",
    stage: "run",
    code: "rate-limit",
    error_name: "ModelCallError",
    http_status: 529,
    provider: "anthropic",
    model: "claude-sonnet-5",
    input_chars: 12345,
    app_version: "0.28.2",
    platform: "ios",
    occurred_at: "2026-11-29T08:30:00.000Z",
  });
});

test("nothing is sent without a backend, without consent, without a device id or signed out", async () => {
  const cases: Partial<FailureReportDeps>[] = [
    { backend: { url: "", key: "pk" } },
    { consent: async () => false },
    { deviceInfo: async () => null },
    { session: async () => ({ kind: "signed-out" }) },
    { session: async () => ({ kind: "unreachable", userId: "user-1" }) },
  ];
  for (const over of cases) {
    const h = harness(over);
    expect(await sendFailureReport(REPORT, h.deps)).toBe(false);
    expect(h.calls).toHaveLength(0);
  }
});

test("consent is read before a session is asked for", async () => {
  const h = harness({ consent: async () => false });
  await sendFailureReport(REPORT, h.deps);
  expect(h.sessionAsked()).toBe(0);
});

test("a refused or failed upload is dropped without throwing", async () => {
  expect(await sendFailureReport(REPORT, harness({}, 403).deps)).toBe(false);
  const offline = harness({
    fetch: async () => {
      throw new TypeError("Load failed");
    },
  });
  expect(await sendFailureReport(REPORT, offline.deps)).toBe(false);
});

test("a field that does not have its fixed shape goes out as null, never as text", () => {
  const sentence = "the reader said the lesion studies were the point";
  const row = failureReportRow(
    {
      ...REPORT,
      stage: sentence,
      code: sentence,
      errorName: sentence,
      httpStatus: 42,
      provider: sentence,
      model: sentence,
      inputChars: -1,
    },
    DEVICE,
  );
  expect(row).toMatchObject({
    stage: "unknown",
    code: null,
    error_name: null,
    http_status: null,
    provider: null,
    model: null,
    input_chars: null,
  });
  expect(JSON.stringify(row)).not.toContain("lesion");
});

test("model ids with the punctuation providers use are kept", () => {
  for (const model of ["gpt-6.1-terra", "anthropic/claude-sonnet-5", "accounts/fireworks/models/x:latest"]) {
    expect(failureReportRow({ ...REPORT, model }, DEVICE).model).toBe(model);
  }
});
