// The account registration bound to the host (docs/platform/665): account.json
// in AppData, this device's identity and description, and the http plugin.
// platform/sync calls the two report functions and clears the session along
// with the Google credentials; a consent screen would call setAccountConsent; the license check
// (platform/license, docs/platform/713) asks for a session through
// accountSession; memory's background jobs send their failures through
// reportFailure (docs/platform/723).

import { invoke } from "@tauri-apps/api/core";
import { version as osVersion } from "@tauri-apps/plugin-os";
import { appData } from "../app/appdata";
import { writeTextAtomic } from "../app/atomic-fs";
import { currentDeviceId } from "../app/device";
import { currentPlatform } from "../app/platform";
import { cleanTauriFetch } from "../app/tauri-fetch";
import { readAppVersion } from "../app/version";
import { ACCOUNT_BACKEND } from "./endpoint";
import { sendFailureReport, type FailureReport } from "./failures";
import {
  parseAccountState,
  reportAfterSignIn as reportAfterSignInWith,
  reportOnStartup as reportOnStartupWith,
  type AccountState,
  type DeviceInfo,
  type ReportDeps,
} from "./report";
import { ensureSession, type SessionOutcome } from "./session";
import { createAccountStore } from "./store";

export { ACCOUNT_BACKEND } from "./endpoint";
export { functionUrl, type FetchLike, type SupabaseBackend, type SupabaseSession } from "./supabase";
export type { SessionOutcome } from "./session";
export type { FailureJob, FailureReport } from "./failures";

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

// One report's dependencies, built when it starts (store.ts sessionWriter).
function reportDeps(): ReportDeps {
  return {
    backend: ACCOUNT_BACKEND,
    loadState,
    update: store.update,
    storeSession: store.sessionWriter(),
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
  return reportOnStartupWith(idToken, reportDeps());
}

// A usable Supabase session regardless of consent (session.ts). `idToken` is
// platform/sync's freshIdToken, handed in because sync imports this directory.
// Never throws.
export function accountSession(
  idToken: () => Promise<string | null>,
  opts: { forceRefresh?: boolean } = {},
): Promise<SessionOutcome> {
  return ensureSession(
    {
      backend: ACCOUNT_BACKEND,
      loadSession: async () => (await loadState()).session,
      storeSession: store.sessionWriter(),
      idToken,
      fetch: tauriFetch,
      now: Date.now,
    },
    opts,
  );
}

// Drops the stored Supabase session. Never throws.
export async function clearAccountSession(): Promise<void> {
  await store.clearSession().catch(() => {});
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
