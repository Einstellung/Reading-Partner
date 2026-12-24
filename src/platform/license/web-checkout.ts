// Web checkout bound to the host (docs/platform/1038): chooses whether this
// device buys through a store or web checkout, and opens either the dynamic
// Creem checkout session (via the create-checkout Edge Function) or a legacy
// static checkout link in the system browser. Off while both
// WEB_CHECKOUT_ENABLED is false and WEB_CHECKOUT_URL is empty.

import { platform as osPlatform } from "@tauri-apps/plugin-os";
import { ACCOUNT_BACKEND, accountSession, functionUrl, type FetchLike, type SupabaseBackend } from "../account";
import type { SessionOutcome } from "../account/session";
import { openExternal } from "../app/external-link";
import { purchasesAvailable } from "../app/purchases";
import { cleanTauriFetch } from "../app/tauri-fetch";
import { currentAppAccount } from "../sync";
import { freshIdToken } from "../sync/auth";
import { ANDROID_DISTRIBUTION, WEB_CHECKOUT_ENABLED, WEB_CHECKOUT_URL } from "./config";
import { checkoutUrl, choosePurchasePath, type PurchasePath } from "./purchase-path";

function osName(): string | null {
  try {
    return osPlatform();
  } catch {
    // Not under Tauri (unit tests, plain-browser dev).
    return null;
  }
}

export interface CreateCheckoutDeps {
  backend: SupabaseBackend;
  session: (opts?: { forceRefresh?: boolean }) => Promise<SessionOutcome>;
  fetch: FetchLike;
}

function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// Calls the create-checkout Edge Function with the caller's Supabase session
// (retrying once on 401 after a forced refresh). Never throws.
export async function requestCreemCheckoutUrl(deps: CreateCheckoutDeps): Promise<string | null> {
  if (!deps.backend.url) return null;
  const call = (accessToken: string) =>
    deps.fetch(functionUrl(deps.backend, "create-checkout"), {
      method: "POST",
      headers: {
        apikey: deps.backend.key,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });

  try {
    let got = await deps.session();
    if (got.kind !== "session") return null;
    let res = await call(got.session.accessToken);
    if (res.status === 401) {
      got = await deps.session({ forceRefresh: true });
      if (got.kind !== "session") return null;
      res = await call(got.session.accessToken);
    }
    if (!res.ok) return null;
    const body = (await res.json()) as { checkoutUrl?: unknown } | null;
    return httpsUrl(body?.checkoutUrl);
  } catch {
    return null;
  }
}

export function devicePurchasePath(): PurchasePath {
  return choosePurchasePath({
    os: osName(),
    androidDistribution: ANDROID_DISTRIBUTION,
    storeAvailable: purchasesAvailable(),
    webCheckoutUrl: WEB_CHECKOUT_URL,
    webCheckoutEnabled: WEB_CHECKOUT_ENABLED && Boolean(ACCOUNT_BACKEND.url),
  });
}

export async function openWebCheckout(userId: string): Promise<boolean> {
  if (WEB_CHECKOUT_ENABLED && ACCOUNT_BACKEND.url) {
    const url = await requestCreemCheckoutUrl({
      backend: ACCOUNT_BACKEND,
      session: (opts) => accountSession(freshIdToken, opts),
      fetch: (u, init) => cleanTauriFetch(u, init),
    });
    if (!url) return false;
    openExternal(url);
    return true;
  }

  const email = (await currentAppAccount().catch(() => null))?.email ?? null;
  const url = checkoutUrl(WEB_CHECKOUT_URL, userId, email);
  if (!url) return false;
  openExternal(url);
  return true;
}
