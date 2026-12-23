// Which sentence each license state and failure is said with (docs/platform/1038).

import type { MessageKey } from "../../../i18n";
import type { LockAction, LockReason, UpgradeAction } from "../../../platform/license/decide";
import type { ActionError } from "../../../platform/license/gate";
import type { PurchasePath } from "../../../platform/license/purchase-path";

// The gate's sentences that take no parameter: every one except Buy and Upgrade CTA.
type LicenseKey = Exclude<
  Extract<MessageKey, `shell.license.${string}`>,
  "shell.license.buy" | "shell.license.upgrade.ctaShort" | "shell.license.email.codeSent"
>;

export function lockTitleKey(_reason: LockReason): LicenseKey {
  return "shell.license.lock.bannedTitle";
}

export function lockBodyKey(_reason: LockReason): LicenseKey {
  return "shell.license.lock.bannedBody";
}

// Null where the press needs no sentence: the buyer cancelled the sheet.
export function actionErrorKey(error: ActionError): LicenseKey | null {
  switch (error) {
    case "cancelled":
      return null;
    case "unavailable":
      return "shell.license.error.unavailable";
    case "pending":
      return "shell.license.error.pending";
    case "failed":
      return "shell.license.error.failed";
    case "not-yet":
      return "shell.license.error.notYet";
  }
}

// The plain line above the upgrade dialog's buttons: where to buy when this
// device cannot, or what to do once the web checkout is open. Null for none.
export function upgradeNoteKey(path: PurchasePath, checkoutOpened: boolean): LicenseKey | null {
  if (path === "none") return "shell.license.buyElsewhere";
  if (path === "web" && checkoutOpened) return "shell.license.checkoutOpened";
  return null;
}

// The label of every lock/upgrade action except Buy, which carries the price.
export function actionLabelKey(
  action: LockAction | Exclude<UpgradeAction, "buy">,
): LicenseKey {
  switch (action) {
    case "restore":
      return "shell.license.restore";
    case "refresh":
      return "shell.license.refresh";
    case "delete-account":
      return "shell.license.deleteAccount";
    case "sign-out":
      return "shell.license.signOut";
  }
}
