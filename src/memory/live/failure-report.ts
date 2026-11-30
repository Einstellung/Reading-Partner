// Sends a failed dream or distillation pass to the backend (docs/platform/723).
// Fire and forget: called after the local record is written, never awaited by
// the job, and a report that does not go out is dropped. The session comes
// from the account registration with platform/sync's Google id_token behind it,
// the same pair the license check uses.

import { reportFailure, type FailureReport } from "../../platform/account";
import { freshIdToken } from "../../platform/sync/auth";

export function sendFailureReport(report: FailureReport | null): void {
  if (!report) return;
  void reportFailure(report, freshIdToken).catch(() => false);
}
