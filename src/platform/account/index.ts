// The account registration bound to the host (docs/platform/665): account.json
// in AppData, this device's identity and description, and the http plugin.
// The license check (platform/license, docs/platform/713) asks for the Google
// or Apple app session. Memory's background jobs send their failures through
// reportFailure (docs/platform/723).

import { invoke } from "@tauri-apps/api/core";
import { version as osVersion } from "@tauri-apps/plugin-os";
import { appData } from "../app/appdata";
import { appleSignInAvailable, signInWithApple } from "../app/apple-sign-in";
import { writeTextAtomic } from "../app/atomic-fs";
import { currentDeviceId } from "../app/device";
import { currentPlatform } from "../app/platform";
import { cleanTauriFetch } from "../app/tauri-fetch";
import { readAppVersion } from "../app/version";
import { signInAppleAccount, type AppleAccountSignInResult } from "./apple";
import {
  EMAIL_SIGN_IN_ENABLED,
  sendEmailOtpCode,
  verifyEmailOtpCode,
  type EmailOtpRequestResult,
  type EmailOtpVerifyResult,
} from "./email";
import { ACCOUNT_BACKEND } from "./endpoint";
import { sendFailureReport, type FailureReport } from "./failures";
import {
  parseAccountState,
  reportAfterSignIn as reportAfterSignInWith,
  reportOnStartup as reportOnStartupWith,
  reportSignedInSession,
  usesGoogleAccount,
  type AccountState,
  type DeviceInfo,
  type ReportDeps,
} from "./report";
import { standaloneSessionRefused, ensureSession, type SessionOutcome } from "./session";
import { createAccountStore } from "./store";
import { isStandaloneProvider, refreshSession, type SupabaseSession } from "./supabase";

export { ACCOUNT_BACKEND } from "./endpoint";
export { functionUrl, type FetchLike, type SupabaseBackend, type SupabaseSession } from "./supabase";
export type { SessionOutcome } from "./session";
export type { FailureJob, FailureReport } from "./failures";
export type { AppleAccountSignInResult } from "./apple";
export { EMAIL_SIGN_IN_ENABLED, type EmailOtpRequestResult, type EmailOtpVerifyResult } from "./email";

const ACCOUNT_FILE = "account.json";

async function loadState(): Promise<AccountState> {
  try {
    if (!(await appData.exists(ACCOUNT_FILE))) return parseAccountState(null);
    return parseAccountState(JSON.parse(await appData.readText(ACCOUNT_FILE)));
  } catch {
    return parseAccountState(null);
  }
}

const store = createAccountStore({
  load: loadState,
  save: (state) => writeTextAtomic(ACCOUNT_FILE, JSON.stringify(state, null, 2)),
});

function readOsVersion(): string | null {
  try {
    return osVersion() || null;
  } catch {
    return null;
  }
}

// The hardware model from the Rust side (src-tauri/src/device_model.rs), e.g.
// "iPad14,1". Null where the host has no answer.
async function readModel(): Promise<string | null> {
  try {
    return (await invoke<string | null>("device_model")) ?? null;
  } catch {
    return null;
  }
}

async function deviceInfo(): Promise<DeviceInfo | null> {
  const id = currentDeviceId();
  if (!id) return null;
  return {
    id,
    platform: currentPlatform(),
    osVersion: readOsVersion(),
    model: await readModel(),
    appVersion: await readAppVersion(),
  };
}

const tauriFetch: ReportDeps["fetch"] = (url, init) => cleanTauriFetch(url, init);

const identityListeners = new Set<() => void>();

export function observeAccountIdentity(onChange: () => void): () => void {
  identityListeners.add(onChange);
  return () => identityListeners.delete(onChange);
}

function accountIdentityChanged(): void {
  for (const listener of identityListeners) listener();
}

// Refresh tokens rotate. Startup registration, AI and the license check can
// all encounter the same expiring session, so they share its refresh and save.
const refreshing = new Map<string, Promise<SupabaseSession>>();

function refreshStoredSession(stored: SupabaseSession): Promise<SupabaseSession> {
  const pending = refreshing.get(stored.refreshToken);
  if (pending) return pending;
  const write = store.sessionWriter();
  const next = (async () => {
    const current = (await loadState()).session;
    if (!current || current.provider !== stored.provider || current.userId !== stored.userId) {
      throw new Error("The account changed.");
    }
    if (current.refreshToken !== stored.refreshToken) return current;
    try {
      const session = await refreshSession(ACCOUNT_BACKEND, stored.refreshToken, tauriFetch, Date.now(), stored);
      const saved = await write(session, stored).catch(() => undefined);
      if (saved === false) throw new Error("The account changed.");
      return session;
    } catch (error) {
      if (isStandaloneProvider(stored.provider) && standaloneSessionRefused(error)) {
        if (await store.clearSession({ expected: stored }).catch(() => false)) accountIdentityChanged();
      }
      throw error;
    }
  })().finally(() => refreshing.delete(stored.refreshToken));
  refreshing.set(stored.refreshToken, next);
  return next;
}

// One report's dependencies, built when it starts (store.ts sessionWriter).
function reportDeps(): ReportDeps {
  const write = store.sessionWriter();
  return {
    backend: ACCOUNT_BACKEND,
    loadState,
    update: store.update,
    storeSession: async (session) => {
      if (!(await write(session))) throw new Error("The account changed.");
    },
    refreshStoredSession,
    deviceInfo,
    fetch: tauriFetch,
    now: Date.now,
  };
}

export async function hasAccountConsent(): Promise<boolean> {
  return (await loadState()).consent;
}

// Whether the registration may run. On unless this has been set to false.
export async function setAccountConsent(consent: boolean): Promise<void> {
  await store.update((state) => ({ ...state, consent }));
}

export function reportAfterSignIn(idToken: string | null): Promise<boolean> {
  return reportAfterSignInWith(idToken, reportDeps());
}

export function reportOnStartup(idToken: () => Promise<string | null>): Promise<boolean> {
  return reportOnStartupWith(() => googleAccountToken(idToken), reportDeps());
}

export async function reportAppleOnStartup(): Promise<boolean> {
  if (!isStandaloneProvider((await loadState()).session?.provider)) return false;
  return reportOnStartup(async () => null);
}

export const reportStandaloneOnStartup = reportAppleOnStartup;

async function googleAccountToken(idToken: () => Promise<string | null>): Promise<string | null> {
  return (await appAccountUsesGoogle()) ? idToken() : null;
}

export async function appAccountUsesGoogle(): Promise<boolean> {
  return usesGoogleAccount(await loadState());
}

export async function selectGoogleAccount(): Promise<void> {
  if (await store.selectGoogleAccount()) accountIdentityChanged();
}

export async function markGoogleDriveOnly(): Promise<void> {
  await store.markDriveOnly();
}

export type AppAccountIdentity = { provider: "apple" | "email" | "google"; email: string | null };

export async function appAccountIdentity(
  google: () => Promise<{ signedIn: boolean; email: string | null }>,
): Promise<AppAccountIdentity | null> {
  const state = await loadState();
  if (isStandaloneProvider(state.session?.provider)) {
    return { provider: state.session.provider, email: state.session.email ?? null };
  }
  if (!usesGoogleAccount(state)) return null;
  const profile = await google();
  return profile.signedIn ? { provider: "google", email: profile.email } : null;
}

export function appAppleSignInAvailable(): Promise<boolean> {
  return ACCOUNT_BACKEND.url ? appleSignInAvailable() : Promise.resolve(false);
}

export function appEmailSignInAvailable(): boolean {
  return EMAIL_SIGN_IN_ENABLED && Boolean(ACCOUNT_BACKEND.url);
}

export function requestEmailSignInCode(email: string): Promise<EmailOtpRequestResult> {
  return sendEmailOtpCode({
    backend: ACCOUNT_BACKEND,
    email,
    fetch: tauriFetch,
  });
}

export function verifyEmailSignInCode(email: string, code: string): Promise<EmailOtpVerifyResult> {
  const activate = store.standaloneSignInWriter();
  return verifyEmailOtpCode({
    backend: ACCOUNT_BACKEND,
    email,
    code,
    activateSession: async (session) => {
      const saved = await activate(session);
      if (saved) {
        accountIdentityChanged();
        void reportSignedInSession(session, reportDeps());
      }
      return saved;
    },
    fetch: tauriFetch,
    now: Date.now,
  });
}

export async function isWelcomeDismissed(): Promise<boolean> {
  return (await loadState()).welcomeDismissed === true;
}

export function dismissWelcomeScreen(): Promise<void> {
  return store.dismissWelcome();
}

let appleSignIn: Promise<AppleAccountSignInResult> | null = null;

export function signInToApple(): Promise<AppleAccountSignInResult> {
  if (appleSignIn) return appleSignIn;
  const activate = store.appleSignInWriter();
  appleSignIn = signInAppleAccount({
    backend: ACCOUNT_BACKEND,
    signIn: signInWithApple,
    activateSession: async (session) => {
      const saved = await activate(session);
      if (saved) {
        accountIdentityChanged();
        void reportSignedInSession(session, reportDeps());
      }
      return saved;
    },
    fetch: tauriFetch,
    now: Date.now,
  }).finally(() => {
    appleSignIn = null;
  });
  return appleSignIn;
}

// A usable Supabase session regardless of consent (session.ts). `idToken` is
// platform/sync's freshIdToken, handed in because sync imports this directory.
// Never throws.
export function accountSession(
  idToken: () => Promise<string | null>,
  opts: { forceRefresh?: boolean } = {},
): Promise<SessionOutcome> {
  const write = store.sessionWriter();
  return ensureSession(
    {
      backend: ACCOUNT_BACKEND,
      loadSession: async () => (await loadState()).session,
      storeSession: async (session) => {
        await write(session);
      },
      refreshStoredSession,
      idToken: () => googleAccountToken(idToken),
      fetch: tauriFetch,
      now: Date.now,
    },
    opts,
  );
}

// Drops the stored app session regardless of the Google Drive connection.
export async function clearAccountSession(): Promise<void> {
  if (await store.clearSession()) accountIdentityChanged();
}

export async function clearGoogleAccountSession(): Promise<void> {
  await store.clearSession({ googleOnly: true }).catch(() => {});
}

// One failed background job, as a row in failure_reports (failures.ts). Same
// consent as the device report; the session is accountSession's, so a device
// that is signed out sends nothing. Returns whether the row was accepted; never
// throws.
export function reportFailure(
  report: FailureReport,
  idToken: () => Promise<string | null>,
): Promise<boolean> {
  return sendFailureReport(report, {
    backend: ACCOUNT_BACKEND,
    consent: hasAccountConsent,
    session: () => accountSession(idToken),
    deviceInfo,
    fetch: tauriFetch,
  });
}
