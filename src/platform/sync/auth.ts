// Google OAuth: authorization code + PKCE, forked by platform in signIn().
//
// Desktop (macOS/Windows/Linux): loopback redirect captured by the Rust one-shot
// listener that the ChatGPT login also uses (oauth_callback.rs, invoked as
// start_oauth_callback_listener) — same fixed port, matched on `state`. Sends a
// client_secret alongside PKCE (Desktop client requirement; the secret is not
// confidential, PKCE protects the exchange).
//
// iOS and Android: reverse-DNS custom-scheme redirect captured by
// tauri-plugin-deep-link. No client_secret (public mobile client, PKCE-only).
//
// The consent screen must leave our process: Google answers any request from an
// android.webkit.WebView with disallowed_useragent, and this whole app is one such
// WebView. openUrl (one argument, never `with: "inAppBrowser"`) is what keeps it
// out — the opener plugin's Android side turns it into an ACTION_VIEW intent with
// FLAG_ACTIVITY_NEW_TASK and hands it to startActivity, so the system browser
// opens it as a separate activity and our webview never navigates. Passing
// "inAppBrowser" would route it through a Custom Tab instead, which is also
// out-of-process and acceptable to Google, but it is not what we do.
//
// Coming back: the browser resolves the custom-scheme redirect against the
// intent-filter the deep-link plugin writes into MainActivity, whose launchMode is
// singleTask, so the running instance gets onNewIntent rather than a fresh one and
// the pending state/verifier held here survive. The scheme itself is registered in
// tauri.conf.json; the plugin generates the Info.plist CFBundleURLTypes at iOS
// build time and the intent-filter at Android build time from that one array.
//
// The capture code is shared: the two platforms differ only in which client id
// (and so which scheme) they were built with.
//
// Tokens live in AppData/sync-auth.json, deliberately NOT in the sync range
// (local device credential; see syncFs.ts). The access token is short-lived and
// refreshed from the refresh token within the expiry skew; a refresh that fails
// with invalid_grant clears the stored tokens and throws GoogleAuthError so the
// engine drops to signed-out and prompts for re-login (docs/13).

import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { clearGoogleAccountSession } from "../account";
import { appData } from "../app/appdata";
import { writeTextAtomic } from "../app/atomic-fs";
import { base64Url, generatePKCE } from "../app/oauth";
import { cleanTauriFetch } from "../app/tauri-fetch";
import { activeAuthFlow, AUTHORIZE_URL, GOOGLE_SCOPES, TOKEN_URL } from "./googleConfig";
import { t } from "../../i18n";
import {
  authCodeBody,
  buildAuthUrl,
  matchesRedirect,
  parseCallbackParams,
  refreshBody,
  type AuthFlow,
} from "./authFlow";
import { errMsg } from "../std/errors";

const AUTH_FILE = "sync-auth.json";
// Refresh this long before the real expiry so an in-flight request never races
// the boundary.
const EXPIRY_SKEW_MS = 5 * 60 * 1000;
// How long to wait for the mobile deep-link redirect before giving up.
const DEEP_LINK_TIMEOUT_MS = 5 * 60 * 1000;

export class GoogleAuthError extends Error {
  // isAuthFailure (backend.ts) recognises it by this name.
  override name = "GoogleAuthError";
}

export interface GoogleAuth {
  access: string;
  refresh: string;
  expires: number; // epoch ms, already skew-adjusted
  email: string | null;
  // Absent in files written before the profile scope was asked for.
  name?: string | null;
}

// --- storage ---------------------------------------------------------------

export async function loadAuth(): Promise<GoogleAuth | null> {
  try {
    if (!(await appData.exists(AUTH_FILE))) return null;
    return JSON.parse(await appData.readText(AUTH_FILE)) as GoogleAuth;
  } catch {
    return null;
  }
}

async function saveAuth(auth: GoogleAuth): Promise<void> {
  await writeTextAtomic(AUTH_FILE, JSON.stringify(auth, null, 2));
}

// Shared Google app credentials go with Drive's credentials when they are
// cleared. An Apple app session can have Drive credentials of its own.
async function clearAuth(): Promise<void> {
  await saveAuth({ access: "", refresh: "", expires: 0, email: null }).catch(() => {});
  await clearGoogleAccountSession();
}

export async function isSignedIn(): Promise<boolean> {
  const a = await loadAuth();
  return !!a && !!a.refresh;
}

export async function currentEmail(): Promise<string | null> {
  return (await loadAuth())?.email ?? null;
}

export interface IdTokenProfile {
  email: string | null;
  name: string | null;
}

// Pull the email and name claims out of an OIDC id_token without verifying the
// signature — they are only used for display and stored locally, never for
// authorization. Pure and unit-tested.
export function parseIdTokenClaims(idToken: string | undefined): IdTokenProfile {
  const none = { email: null, name: null };
  if (!idToken) return none;
  const parts = idToken.split(".");
  if (parts.length < 2) return none;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(payload + "=".repeat((4 - (payload.length % 4)) % 4));
    const claims = JSON.parse(json) as { email?: unknown; name?: unknown };
    return {
      email: typeof claims.email === "string" ? claims.email : null,
      name: typeof claims.name === "string" ? claims.name : null,
    };
  } catch {
    return none;
  }
}

// --- token endpoint --------------------------------------------------------

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await cleanTauriFetch(TOKEN_URL, {
    method: "POST",
    // Origin "" makes the http plugin drop the header (unsafe-headers,
    // pitfall 15); Google's token endpoint has no reason to see a webview origin.
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "" },
    body: new URLSearchParams(body).toString(),
  });
  const text = await res.text();
  if (!res.ok) {
    // invalid_grant on a refresh means the refresh token is dead (revoked or
    // expired) — the caller turns this into a signed-out state.
    if (text.includes("invalid_grant")) throw new GoogleAuthError("invalid_grant");
    throw new Error(t("shell.auth.tokenRequestFailed", { status: res.status, text }));
  }
  return JSON.parse(text) as TokenResponse;
}

function requireFlow(): AuthFlow {
  const flow = activeAuthFlow();
  if (!flow) throw new Error(t("shell.auth.notConfigured"));
  return flow;
}

// --- login: desktop loopback -----------------------------------------------

async function captureLoopbackCode(flow: AuthFlow, challenge: string, state: string): Promise<string> {
  // Bind the listener before opening the browser (it binds synchronously).
  // Port/path come from the registered redirect URI (127.0.0.1:53692/callback).
  const redirect = new URL(flow.redirectUri);
  const listener = invoke<{ code: string; state: string }>("start_oauth_callback_listener", {
    expectedState: state,
    port: Number(redirect.port),
    path: redirect.pathname,
  });
  await openUrl(buildAuthUrl(AUTHORIZE_URL, flow, GOOGLE_SCOPES, challenge, state));
  try {
    return (await listener).code;
  } catch (e) {
    throw new Error(t("shell.auth.redirectCaptureFailed", { error: errMsg(e) }));
  }
}

// --- login: mobile custom scheme (iOS + Android) ----------------------------

// Resolve the authorization code from a deep-link redirect URL, validating that
// it is our scheme and that the returned state matches. Pure branch is in
// authFlow (matchesRedirect / parseCallbackParams); this only threads the
// pending state.
function codeFromRedirect(url: string, flow: AuthFlow, expectedState: string): string | null {
  if (!matchesRedirect(url, flow.redirectUri)) return null;
  const { code, state, error } = parseCallbackParams(url);
  if (error) throw new Error(t("shell.auth.authorizationError", { error }));
  if (!code || state !== expectedState) return null;
  return code;
}

async function captureSchemeCode(flow: AuthFlow, challenge: string, state: string): Promise<string> {
  let resolve!: (code: string) => void;
  let reject!: (err: unknown) => void;
  const pending = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  const tryUrl = (url: string): boolean => {
    try {
      const code = codeFromRedirect(url, flow, state);
      if (code) {
        resolve(code);
        return true;
      }
    } catch (e) {
      reject(e);
      return true;
    }
    return false;
  };

  // Register the running-app listener before opening the browser so no redirect
  // is missed. Also drain getCurrent() in case a cold-start URL is already queued.
  const unlisten = await onOpenUrl((urls) => {
    for (const url of urls) if (tryUrl(url)) break;
  });
  try {
    const start = await getCurrent().catch(() => null);
    if (start) for (const url of start) if (tryUrl(url)) break;

    await openUrl(buildAuthUrl(AUTHORIZE_URL, flow, GOOGLE_SCOPES, challenge, state));

    const timeout = new Promise<never>((_, rej) =>
      setTimeout(() => rej(new Error(t("shell.auth.signInTimedOut"))), DEEP_LINK_TIMEOUT_MS),
    );
    return await Promise.race([pending, timeout]);
  } finally {
    unlisten();
  }
}

// --- login -----------------------------------------------------------------

// Returns the id_token of the sign-in, for the account registration
// (platform/account) to send on.
export async function signIn(): Promise<string | null> {
  const flow = requireFlow();
  const { verifier, challenge } = await generatePKCE();
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));

  // Keyed on the loopback flow rather than on each scheme flow, so a future
  // scheme platform cannot silently inherit the listener it has no use for.
  const code =
    flow.kind === "desktop-loopback"
      ? await captureLoopbackCode(flow, challenge, state)
      : await captureSchemeCode(flow, challenge, state);

  const token = await tokenRequest(authCodeBody(flow, code, verifier));
  if (!token.refresh_token) {
    throw new Error(t("shell.auth.noRefreshToken"));
  }
  const profile = parseIdTokenClaims(token.id_token);
  await saveAuth({
    access: token.access_token,
    refresh: token.refresh_token,
    expires: Date.now() + token.expires_in * 1000 - EXPIRY_SKEW_MS,
    email: profile.email,
    name: profile.name,
  });
  return token.id_token ?? null;
}

export async function signOut(): Promise<void> {
  await clearAuth();
}

// Returns a usable access token, refreshing (and persisting) when the stored one
// is within the expiry skew. Throws GoogleAuthError when not signed in or when
// the refresh token is dead (after clearing the stored credentials).
export async function getAccessToken(): Promise<string> {
  const auth = await loadAuth();
  if (!auth || !auth.refresh) throw new GoogleAuthError("not signed in");
  if (Date.now() < auth.expires && auth.access) return auth.access;

  const flow = requireFlow();
  let token: TokenResponse;
  try {
    token = await tokenRequest(refreshBody(flow, auth.refresh));
  } catch (e) {
    if (e instanceof GoogleAuthError) {
      await clearAuth();
      throw e;
    }
    throw e;
  }
  const next = afterRefresh(auth, token);
  await saveAuth(next);
  return next.access;
}

function afterRefresh(auth: GoogleAuth, token: TokenResponse): GoogleAuth {
  const profile = parseIdTokenClaims(token.id_token);
  return {
    access: token.access_token,
    // A refresh response usually omits refresh_token; keep the existing one.
    refresh: token.refresh_token ?? auth.refresh,
    expires: Date.now() + token.expires_in * 1000 - EXPIRY_SKEW_MS,
    email: profile.email ?? auth.email,
    name: profile.name ?? auth.name ?? null,
  };
}

// A current id_token, for the daily account registration (platform/account).
// The one from sign-in is an hour old at most and is not kept, so this always
// refreshes. Null when signed out or when Google returns no id_token; a failed
// refresh throws and leaves the stored credentials alone (getAccessToken is the
// path that decides a dead refresh token means signed out).
export async function freshIdToken(): Promise<string | null> {
  const auth = await loadAuth();
  if (!auth || !auth.refresh) return null;
  const token = await tokenRequest(refreshBody(requireFlow(), auth.refresh));
  await saveAuth(afterRefresh(auth, token));
  return token.id_token ?? null;
}
