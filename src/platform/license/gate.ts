// The license gate over the app's lifetime (docs/platform/1038): a check on
// start, again on coming back to the foreground when the last one is old or
// the app is not unlimited, and again whenever the app sign-in changes. It
// holds the view, whether the upgrade dialog is open, and runs what their
// buttons ask for. Disabled, it never checks and stays open.

import type { EmailOtpRequestResult, EmailOtpVerifyResult } from "../account/email";
import type { IdTokenProvider } from "../account/supabase";
import { canImportBook, FREE_OPEN, OPEN, shouldRecheck, type GateView } from "./decide";
import type { PurchasePath } from "./purchase-path";

export type PurchaseResult = { ok: true } | { ok: false; error: string };

// The store side of Buy and Restore, keyed by the Supabase user id (RevenueCat's
// app_user_id).
export interface PurchaseHandlers {
  buy: (appUserId: string) => Promise<PurchaseResult>;
  restore: (appUserId: string) => Promise<PurchaseResult>;
}

// What a button's press came to, for the screen to say. "pending": the store
// took the purchase but the server does not show it yet. "not-yet": Refresh
// found no purchase on the account.
export type ActionError = "unavailable" | "cancelled" | "failed" | "pending" | "not-yet";
export type ActionResult = { ok: true } | { ok: false; error: ActionError };

export interface GateDeps {
  enabled: boolean;
  check: () => Promise<GateView>;
  now: () => number;
  // Each returns its undo.
  observeForeground: (onForeground: () => void) => () => void;
  observeSignIn: (onChange: () => void) => () => void;
  signIn: (provider: IdTokenProvider) => Promise<void | ActionResult>;
  // Signs out of the app account and drops this device's license answer.
  signOut: () => Promise<void>;
  // True when the server deleted the account.
  deleteAccount: () => Promise<boolean>;
  purchases: PurchaseHandlers;
  // How this device buys (purchase-path.ts). Asked when needed, not at start.
  purchasePath: () => PurchasePath;
  // Opens the web checkout for this user in the system browser; false when
  // there is no link to open.
  openCheckout: (userId: string) => Promise<boolean>;
  // Counts active books/documents toward the free 1-book limit.
  countActiveBooks?: () => Promise<number>;
  // Persists that the first-launch welcome screen was skipped.
  dismissWelcome?: () => Promise<void>;
  requestEmailOtp?: (email: string) => Promise<EmailOtpRequestResult>;
  verifyEmailOtp?: (email: string, code: string) => Promise<EmailOtpVerifyResult>;
}

export interface LicenseGate {
  get: () => GateView;
  upgradeOpen: () => boolean;
  openUpgrade: () => void;
  closeUpgrade: () => void;
  purchasePath: () => PurchasePath;
  subscribe: (listener: () => void) => () => void;
  // Starts the checks; returns the undo. A no-op while disabled.
  start: () => () => void;
  recheck: () => Promise<GateView>;
  // recheck, as a button's press.
  retry: () => Promise<ActionResult>;
  dismissWelcome: () => Promise<void>;
  requireImportSlot: () => Promise<boolean>;
  signIn: (provider?: IdTokenProvider) => Promise<ActionResult>;
  requestEmailOtp: (email: string) => Promise<EmailOtpRequestResult>;
  verifyEmailOtp: (email: string, code: string) => Promise<EmailOtpVerifyResult>;
  signOut: () => Promise<ActionResult>;
  deleteAccount: () => Promise<ActionResult>;
  // Store path: the purchase, then a re-check. Web path: opens the checkout
  // and answers ok once it is open; the purchase shows up on Refresh.
  buy: () => Promise<ActionResult>;
  restore: () => Promise<ActionResult>;
  // A re-check that says "not-yet" when the account is still not unlocked.
  refresh: () => Promise<ActionResult>;
}

function storeError(error: string): ActionError {
  return error === "unavailable" || error === "cancelled" ? error : "failed";
}

function isUnlimited(view: GateView): boolean {
  return view.view === "open" && view.tier === "unlimited";
}

export function createLicenseGate(deps: GateDeps): LicenseGate {
  let view: GateView = OPEN;
  let upgradeVisible = false;
  let lastCheckAt: number | null = null;
  let inflight: Promise<GateView> | null = null;
  let checkAgain = false;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const l of listeners) l();
  };

  const set = (next: GateView): void => {
    view = next;
    if (isUnlimited(next)) upgradeVisible = false;
    emit();
  };

  const setUpgradeVisible = (next: boolean): void => {
    if (upgradeVisible === next) return;
    upgradeVisible = next;
    emit();
  };

  const recheck = (): Promise<GateView> => {
    if (!deps.enabled) return Promise.resolve(view);
    inflight ??= deps
      .check()
      .catch(() => OPEN)
      .then((next) => {
        lastCheckAt = deps.now();
        if (!checkAgain) set(next);
        return next;
      })
      .finally(() => {
        inflight = null;
        if (checkAgain) {
          checkAgain = false;
          void recheck();
        }
      });
    return inflight;
  };

  const userId = (): string | null =>
    view.view === "open" || view.view === "locked" ? view.userId : null;

  const afterStore = async (result: PurchaseResult): Promise<ActionResult> => {
    if (!result.ok) return { ok: false, error: storeError(result.error) };
    const next = await recheck();
    return isUnlimited(next) ? { ok: true } : { ok: false, error: "pending" };
  };

  const guarded = async (run: () => Promise<ActionResult>): Promise<ActionResult> => {
    if (!deps.enabled) return { ok: false, error: "unavailable" };
    try {
      return await run();
    } catch {
      return { ok: false, error: "failed" };
    }
  };

  return {
    get: () => view,
    upgradeOpen: () => upgradeVisible,
    openUpgrade: () => {
      if (!deps.enabled) return;
      setUpgradeVisible(true);
    },
    closeUpgrade: () => setUpgradeVisible(false),
    purchasePath: () => deps.purchasePath(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => {
      if (!deps.enabled) return () => {};
      const offForeground = deps.observeForeground(() => {
        if (shouldRecheck(view, lastCheckAt, deps.now())) void recheck();
      });
      const offSignIn = deps.observeSignIn(() => {
        if (inflight) checkAgain = true;
        else void recheck();
      });
      void recheck();
      return () => {
        offForeground();
        offSignIn();
      };
    },
    recheck,
    retry: () =>
      guarded(async () => {
        await recheck();
        return { ok: true };
      }),
    dismissWelcome: async () => {
      if (!deps.enabled) return;
      await deps.dismissWelcome?.().catch(() => {});
      if (view.view === "welcome") {
        view = FREE_OPEN;
        emit();
      }
    },
    requireImportSlot: async () => {
      if (!deps.enabled) return true;
      if (isUnlimited(view)) return true;
      if (view.view === "locked") return false;
      const count = deps.countActiveBooks ? await deps.countActiveBooks().catch(() => 0) : 0;
      if (canImportBook(view, count)) return true;
      setUpgradeVisible(true);
      return false;
    },
    signIn: (provider = "google") =>
      guarded(async () => {
        const result = await deps.signIn(provider);
        if (result && !result.ok) return result;
        await recheck();
        return { ok: true };
      }),
    requestEmailOtp: async (email) => {
      if (!deps.requestEmailOtp) return { ok: false, error: "unavailable" };
      try {
        return await deps.requestEmailOtp(email);
      } catch {
        return { ok: false, error: "failed" };
      }
    },
    verifyEmailOtp: async (email, code) => {
      if (!deps.verifyEmailOtp) return { ok: false, error: "unavailable" };
      try {
        const result = await deps.verifyEmailOtp(email, code);
        if (result.ok) await recheck();
        return result;
      } catch {
        return { ok: false, error: "failed" };
      }
    },
    signOut: () =>
      guarded(async () => {
        await deps.signOut();
        setUpgradeVisible(false);
        await recheck();
        return { ok: true };
      }),
    deleteAccount: () =>
      guarded(async () => {
        if (!(await deps.deleteAccount())) return { ok: false, error: "failed" };
        await deps.signOut();
        setUpgradeVisible(false);
        await recheck();
        return { ok: true };
      }),
    buy: () =>
      guarded(async () => {
        const id = userId();
        if (!id) return { ok: false, error: "failed" };
        const path = deps.purchasePath();
        if (path === "web") {
          return (await deps.openCheckout(id)) ? { ok: true } : { ok: false, error: "unavailable" };
        }
        if (path !== "store") return { ok: false, error: "unavailable" };
        return afterStore(await deps.purchases.buy(id));
      }),
    restore: () =>
      guarded(async () => {
        const id = userId();
        if (!id) return { ok: false, error: "failed" };
        if (deps.purchasePath() !== "store") return { ok: false, error: "unavailable" };
        return afterStore(await deps.purchases.restore(id));
      }),
    refresh: () =>
      guarded(async () => {
        const next = await recheck();
        return isUnlimited(next) ? { ok: true } : { ok: false, error: "not-yet" };
      }),
  };
}
