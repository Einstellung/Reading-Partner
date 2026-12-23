// Email OTP sign-in (docs/platform/1038): request a 6-digit code from Supabase
// and exchange it for a standalone app session that does not touch Drive sync.
// Ships switched off until custom SMTP (Resend) and Supabase OTP templates are
// configured.

export const EMAIL_SIGN_IN_ENABLED = false;

import {
  requestEmailOtp,
  SupabaseHttpError,
  verifyEmailOtp,
  type FetchLike,
  type SupabaseBackend,
  type SupabaseSession,
} from "./supabase";

export type EmailOtpRequestResult =
  | { ok: true }
  | { ok: false; error: "invalid-email" | "rate-limited" | "unavailable" | "failed" };

export type EmailOtpVerifyResult =
  | { ok: true }
  | { ok: false; error: "invalid-code" | "unavailable" | "failed" | "cancelled" };

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function normalizeOtpCode(code: string): string {
  return code.replace(/[\s-]+/g, "");
}

export interface EmailOtpRequestDeps {
  backend: SupabaseBackend;
  email: string;
  fetch: FetchLike;
}

export async function sendEmailOtpCode(deps: EmailOtpRequestDeps): Promise<EmailOtpRequestResult> {
  if (!deps.backend.url) return { ok: false, error: "unavailable" };
  if (!isValidEmail(deps.email)) return { ok: false, error: "invalid-email" };
  try {
    await requestEmailOtp(deps.backend, deps.email, deps.fetch);
    return { ok: true };
  } catch (e) {
    if (e instanceof SupabaseHttpError && e.status === 429) {
      return { ok: false, error: "rate-limited" };
    }
    return { ok: false, error: "failed" };
  }
}

export interface EmailOtpVerifyDeps {
  backend: SupabaseBackend;
  email: string;
  code: string;
  activateSession: (session: SupabaseSession) => Promise<boolean>;
  fetch: FetchLike;
  now: () => number;
}

export async function verifyEmailOtpCode(deps: EmailOtpVerifyDeps): Promise<EmailOtpVerifyResult> {
  if (!deps.backend.url) return { ok: false, error: "unavailable" };
  const token = normalizeOtpCode(deps.code);
  if (!isValidEmail(deps.email) || !/^\d{6,8}$/.test(token)) {
    return { ok: false, error: "invalid-code" };
  }
  try {
    const session = await verifyEmailOtp(deps.backend, deps.email, token, deps.fetch, deps.now());
    return (await deps.activateSession(session)) ? { ok: true } : { ok: false, error: "cancelled" };
  } catch (e) {
    if (e instanceof SupabaseHttpError && [400, 401, 403].includes(e.status)) {
      return { ok: false, error: "invalid-code" };
    }
    return { ok: false, error: "failed" };
  }
}
