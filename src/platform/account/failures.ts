// Failure reports (docs/platform/723): one row per failed background memory job
// (a dream, a distillation pass) into public.failure_reports, so why they fail
// on other people's devices can be read off the backend. Under the same three
// conditions as the device report: the backend is set, consent is on, and the
// device is signed in. A failed upload is dropped; nothing is queued or retried.
//
// Only codes, names and numbers leave the device. Every text field is checked
// against a fixed shape here, at the last step, so an error message or a
// sentence that reached a field by mistake is sent as null rather than as text.

import type { SessionOutcome } from "./session";
import {
  insertRow,
  type DeviceInfo,
  type FetchLike,
  type SupabaseBackend,
} from "./supabase";

export type FailureJob = "dream" | "distill";

export interface FailureReport {
  job: FailureJob;
  // Where the attempt stopped, in the job's own terms: a dream's "request" or
  // "parse", a distillation pass's "setup" or "run".
  stage: string;
  // The fixed category the job sorted the failure into ("network", "auth",
  // "rate-limit", ...), or null when it has none.
  code: string | null;
  // The error's name (platform/std errName): "ModelCallError", "TypeError".
  errorName: string | null;
  httpStatus: number | null;
  provider: string | null;
  model: string | null;
  // The length of the material sent to the model, in characters.
  inputChars: number | null;
  // Epoch ms.
  occurredAt: number;
}

export const FAILURE_REPORTS_TABLE = "failure_reports";

const CODE = /^[a-z][a-z0-9-]{0,31}$/;
const ERROR_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
const PROVIDER = /^[A-Za-z0-9._-]{1,64}$/;
const MODEL = /^[A-Za-z0-9._:/@+-]{1,128}$/;

function shaped(value: string | null, pattern: RegExp): string | null {
  return value !== null && pattern.test(value) ? value : null;
}

function count(value: number | null, min: number, max: number): number | null {
  return value !== null && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

// The row as the table's columns. user_id is not in it: the column defaults to
// the caller (auth.uid()) and clients may not write it.
export function failureReportRow(report: FailureReport, device: DeviceInfo): Record<string, unknown> {
  return {
    device_id: device.id,
    job: report.job,
    stage: shaped(report.stage, CODE) ?? "unknown",
    code: shaped(report.code, CODE),
    error_name: shaped(report.errorName, ERROR_NAME),
    http_status: count(report.httpStatus, 100, 599),
    provider: shaped(report.provider, PROVIDER),
    model: shaped(report.model, MODEL),
    input_chars: count(report.inputChars, 0, 2_000_000_000),
    app_version: device.appVersion.slice(0, 32),
    platform: device.platform.slice(0, 32),
    occurred_at: new Date(report.occurredAt).toISOString(),
  };
}

export interface FailureReportDeps {
  backend: SupabaseBackend;
  consent: () => Promise<boolean>;
  // Never throws (session.ts ensureSession).
  session: () => Promise<SessionOutcome>;
  // Null when the device has no identity yet.
  deviceInfo: () => Promise<DeviceInfo | null>;
  fetch: FetchLike;
}

// Returns whether the row was accepted; never throws.
export async function sendFailureReport(report: FailureReport, deps: FailureReportDeps): Promise<boolean> {
  try {
    if (!deps.backend.url) return false;
    if (!(await deps.consent())) return false;
    const device = await deps.deviceInfo();
    if (!device) return false;
    const outcome = await deps.session();
    if (outcome.kind !== "session") return false;
    await insertRow(deps.backend, outcome.session, FAILURE_REPORTS_TABLE, failureReportRow(report, device), deps.fetch);
    return true;
  } catch {
    return false;
  }
}
