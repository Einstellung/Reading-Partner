// The license gate bound to the host (docs/platform/1038): the Supabase session
// from account.json, the http plugin, WebCrypto, license.json in AppData, the
// app sign-in, and the window's foreground edge. The gate is never started
// while LICENSING_ENABLED is false (config.ts).

import { appData } from "../app/appdata";
import { writeTextAtomic } from "../app/atomic-fs";
import { observeAppLifecycle } from "../app/lifecycle";
import { isIssueEntry, listLibraryEntries } from "../app/library";
import { cleanTauriFetch } from "../app/tauri-fetch";
import {
  ACCOUNT_BACKEND,
  accountSession,
  appAppleSignInAvailable,
  appEmailSignInAvailable,
  dismissWelcomeScreen,
  isWelcomeDismissed,
  requestEmailSignInCode,
  signInToApple,
  verifyEmailSignInCode,
} from "../account";
import {
  isGoogleConfigured,
  observeAppAccount,
  signInToGoogle,
  signOutOfAppAccount,
} from "../sync";
import { freshIdToken } from "../sync/auth";
import { checkLicense, requestAccountDeletion, type CheckDeps } from "./check";
import { LICENSE_PUBLIC_KEY, LICENSING_ENABLED } from "./config";
import { createLicenseGate } from "./gate";
import { purchaseHandlers } from "./store-handlers";
import { devicePurchasePath, openWebCheckout } from "./web-checkout";

export { FREE_BOOK_LIMIT, LEGAL_URLS, LIFETIME_PRICE, LICENSING_ENABLED } from "./config";
export {
  canImportBook,
  lockActions,
  upgradeActions,
  type GateView,
  type LicenseTier,
  type LockAction,
  type LockReason,
  type UpgradeAction,
} from "./decide";
export type { ActionError, ActionResult, LicenseGate } from "./gate";

const LICENSE_FILE = "license.json";

async function countActiveBooks(): Promise<number> {
  const entries = await listLibraryEntries();
  return Object.values(entries).filter((entry) => !isIssueEntry(entry)).length;
}

const checkDeps: CheckDeps = {
  backend: ACCOUNT_BACKEND,
  publicKey: LICENSE_PUBLIC_KEY,
  signInAvailable: async () =>
    isGoogleConfigured() || (await appAppleSignInAvailable()) || appEmailSignInAvailable(),
  session: (opts) => accountSession(freshIdToken, opts),
  fetch: (url, init) => cleanTauriFetch(url, init),
  subtle: globalThis.crypto.subtle,
  readCache: async () =>
    (await appData.exists(LICENSE_FILE)) ? appData.readText(LICENSE_FILE) : null,
  writeCache: (text) => writeTextAtomic(LICENSE_FILE, text),
  welcomeDismissed: isWelcomeDismissed,
  now: Date.now,
};

export async function signOutAppAccount(): Promise<void> {
  await signOutOfAppAccount();
  await appData.remove(LICENSE_FILE).catch(() => {});
}

export async function deleteAppAccount(): Promise<boolean> {
  if (!(await requestAccountDeletion(checkDeps))) return false;
  await signOutAppAccount();
  return true;
}

export const licenseGate = createLicenseGate({
  enabled: LICENSING_ENABLED,
  check: () => checkLicense(checkDeps),
  now: Date.now,
  observeForeground: (onForeground) =>
    observeAppLifecycle(window, { onForeground, onBackground: () => {} }),
  observeSignIn: observeAppAccount,
  signIn: (provider) => (provider === "apple" ? signInToApple() : signInToGoogle()),
  signOut: signOutAppAccount,
  deleteAccount: () => requestAccountDeletion(checkDeps),
  purchases: purchaseHandlers,
  purchasePath: devicePurchasePath,
  openCheckout: openWebCheckout,
  countActiveBooks,
  dismissWelcome: dismissWelcomeScreen,
  requestEmailOtp: requestEmailSignInCode,
  verifyEmailOtp: verifyEmailSignInCode,
});
