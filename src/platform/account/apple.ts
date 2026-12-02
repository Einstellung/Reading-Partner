// Exchange the native Apple credential and activate the resulting app account.

import type { AppleSignInResult } from "../app/apple-sign-in";
import { exchangeIdToken, type FetchLike, type SupabaseBackend, type SupabaseSession } from "./supabase";

export type AppleAccountSignInResult =
  | { ok: true }
  | { ok: false; error: "cancelled" | "unavailable" | "failed" };

interface AppleAccountSignInDeps {
  backend: SupabaseBackend;
  signIn: () => Promise<AppleSignInResult>;
  activateSession: (session: SupabaseSession) => Promise<boolean>;
  fetch: FetchLike;
  now: () => number;
}

export async function signInAppleAccount(deps: AppleAccountSignInDeps): Promise<AppleAccountSignInResult> {
  if (!deps.backend.url) return { ok: false, error: "unavailable" };
  try {
    const result = await deps.signIn();
    if (result.cancelled) return { ok: false, error: "cancelled" };
    if (result.error === "unavailable") return { ok: false, error: "unavailable" };
    if (!result.ok || !result.idToken || !result.nonce) return { ok: false, error: "failed" };
    const session = await exchangeIdToken(deps.backend, result.idToken, deps.fetch, deps.now(), {
      provider: "apple",
      nonce: result.nonce,
    });
    return (await deps.activateSession(session)) ? { ok: true } : { ok: false, error: "cancelled" };
  } catch {
    return { ok: false, error: "failed" };
  }
}
