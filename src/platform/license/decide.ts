// What the app shows, from what the license check learned (docs/platform/1038).
// Pure: the clock and every answer are arguments.

import { CLOCK_SKEW_MS, FREE_BOOK_LIMIT, OFFLINE_GRACE_MS, RECHECK_AFTER_MS } from "./config";
import type { PurchasePath } from "./purchase-path";
import type { LicensePayload } from "./signed";

export type LicenseTier = "unlimited" | "free";
export type LockReason = "banned";

export type GateView =
  | { view: "open"; tier: LicenseTier; userId: string | null }
  | { view: "welcome" }
  | { view: "locked"; reason: LockReason; userId: string | null };

export const OPEN: GateView = { view: "open", tier: "unlimited", userId: null };
export const FREE_OPEN: GateView = { view: "open", tier: "free", userId: null };

// What one check came back with.
export type CheckOutcome =
  // A verified answer from the server, just now.
  | { kind: "answer"; payload: LicensePayload }
  // No session and no way to get one: nobody is signed in.
  | { kind: "signed-out" }
  // Signed in (userId when known), but no verified answer: no network, a server
  // error, a timeout, or an answer whose signature did not check out.
  | { kind: "unreachable"; userId: string | null };

// A verified payload mapped to the 1-book freemium model:
// - "open" / "purchased" -> unlimited library
// - "banned" -> suspended full-screen lock
// - "trial" / "expired" -> open on the free tier (never locks out local reading)
export function viewOfPayload(payload: LicensePayload, _now?: number): GateView {
  switch (payload.status) {
    case "open":
    case "purchased":
      return { view: "open", tier: "unlimited", userId: payload.userId };
    case "banned":
      return { view: "locked", reason: "banned", userId: payload.userId };
    case "trial":
    case "expired":
      return { view: "open", tier: "free", userId: payload.userId };
  }
}

// Whether a cached answer may stand in for the server: issued no more than the
// grace period ago, and not implausibly far in the future.
export function withinGrace(issuedAt: number, now: number): boolean {
  return issuedAt - now <= CLOCK_SKEW_MS && now - issuedAt <= OFFLINE_GRACE_MS;
}

export function decideGate(
  outcome: CheckOutcome,
  cached: LicensePayload | null,
  now: number,
  welcomeDismissed = true,
): GateView {
  switch (outcome.kind) {
    case "signed-out":
      return welcomeDismissed ? FREE_OPEN : { view: "welcome" };
    case "answer":
      return viewOfPayload(outcome.payload, now);
    case "unreachable": {
      // A cached answer counts only for the account it was issued to.
      const belongs =
        cached !== null && (outcome.userId === null || cached.userId === outcome.userId);
      if (belongs && withinGrace(cached.issuedAt, now)) return viewOfPayload(cached, now);
      if (belongs && cached.status === "banned") {
        return { view: "locked", reason: "banned", userId: cached.userId };
      }
      return { view: "open", tier: "free", userId: outcome.userId ?? cached?.userId ?? null };
    }
  }
}

// Whether importing another book is allowed under the current license view.
export function canImportBook(view: GateView, activeBookCount: number): boolean {
  if (view.view === "locked") return false;
  if (view.view === "open" && view.tier === "unlimited") return true;
  return activeBookCount < FREE_BOOK_LIMIT;
}

// Whether coming back to the foreground re-checks. A welcome or locked screen,
// or a free-tier open app (which may have been upgraded elsewhere), always
// re-checks; an unlimited app re-checks once the last answer is old.
export function shouldRecheck(view: GateView, lastCheckAt: number | null, now: number): boolean {
  if (view.view !== "open" || view.tier !== "unlimited") return true;
  return lastCheckAt === null || now - lastCheckAt >= RECHECK_AFTER_MS;
}

// The lock screen's actions for a suspended account.
export type LockAction = "delete-account" | "sign-out";

export function lockActions(_reason: LockReason): LockAction[] {
  return ["delete-account", "sign-out"];
}

// The upgrade dialog's purchase actions for a signed-in user on the device's
// purchase path.
export type UpgradeAction = "buy" | "restore" | "refresh";

export function upgradeActions(
  path: PurchasePath = "store",
  checkoutOpened = false,
): UpgradeAction[] {
  switch (path) {
    case "store":
      return ["buy", "restore"];
    case "web":
      return checkoutOpened ? ["buy", "refresh"] : ["buy"];
    case "none":
      return ["refresh"];
  }
}
