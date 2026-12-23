import { useState, useSyncExternalStore } from "react";
import { useT } from "../../../i18n";
import {
  requestEmailSignInCode,
  signInToApple,
  verifyEmailSignInCode,
} from "../../../platform/account";
import {
  deleteAppAccount,
  licenseGate,
  LICENSING_ENABLED,
  LIFETIME_PRICE,
  signOutAppAccount,
} from "../../../platform/license";
import { isGoogleConfigured, signInToGoogle } from "../../../platform/sync";
import { DeleteAccountButton } from "../license/DeleteAccountButton";
import { EmailOtpForm } from "../license/EmailOtpForm";
import { Button } from "../ui/button";
import { CARD, CARD_ROW, ROW_TITLE } from "./cardStyles";
import { useAppAccount } from "./useAppAccount";

export function LumenAccountCard({
  flat = false,
  appleAvailable = false,
  emailAvailable = false,
}: {
  flat?: boolean;
  appleAvailable?: boolean;
  emailAvailable?: boolean;
} = {}) {
  const t = useT();
  const account = useAppAccount();
  const gateView = useSyncExternalStore(licenseGate.subscribe, licenseGate.get, licenseGate.get);
  const [busy, setBusy] = useState<"google" | "apple" | "sign-out" | "delete" | null>(null);
  const [showEmail, setShowEmail] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async (action: NonNullable<typeof busy>, work: () => Promise<boolean | void>) => {
    setBusy(action);
    setFailed(false);
    try {
      setFailed((await work()) === false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const apple = async () => {
    const result = await signInToApple();
    return result.ok || result.error === "cancelled";
  };

  const isPro = gateView.view === "open" && gateView.tier === "unlimited";
  const isFree = gateView.view === "open" && gateView.tier === "free";

  return (
    <div className={flat ? CARD_ROW : CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className={ROW_TITLE}>{t("settings.account.lumen")}</span>
        <div className="flex min-w-0 items-center gap-2">
          {account && LICENSING_ENABLED && isPro && (
            <span className="inline-flex flex-none items-center rounded-full bg-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-accent">
              {t("shell.license.upgrade.badgePro")}
            </span>
          )}
          {account && (
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
              <span className="h-1.5 w-1.5 flex-none rounded-full bg-status-success" aria-hidden />
              <span className="min-w-0 truncate">{account.email ?? t("settings.connected")}</span>
            </span>
          )}
        </div>
      </div>
      {account === null && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {isGoogleConfigured() && (
              <Button
                type="button"
                className="rounded-full px-4"
                disabled={busy !== null}
                onClick={() => void run("google", signInToGoogle)}
              >
                {busy === "google" ? t("settings.sync.completeInBrowser") : t("settings.sync.signIn")}
              </Button>
            )}
            {appleAvailable && (
              <Button
                type="button"
                variant="outline"
                className="rounded-full px-4"
                disabled={busy !== null}
                onClick={() => void run("apple", apple)}
              >
                {t("shell.license.signIn.apple")}
              </Button>
            )}
            {emailAvailable && !showEmail && (
              <Button
                type="button"
                variant="outline"
                className="rounded-full px-4"
                disabled={busy !== null}
                onClick={() => setShowEmail(true)}
              >
                {t("shell.license.email.toggle")}
              </Button>
            )}
          </div>
          {emailAvailable && showEmail && (
            <EmailOtpForm
              compact
              requestCode={requestEmailSignInCode}
              verifyCode={verifyEmailSignInCode}
              disabled={busy !== null}
              onSuccess={() => setShowEmail(false)}
            />
          )}
        </div>
      )}
      {account && (
        <div className="flex flex-wrap items-center gap-3">
          {LICENSING_ENABLED && isFree && (
            <Button
              type="button"
              size="sm"
              className="rounded-full px-3.5"
              disabled={busy !== null}
              onClick={() => licenseGate.openUpgrade()}
            >
              {t("shell.license.upgrade.ctaShort", { price: LIFETIME_PRICE })}
            </Button>
          )}
          <Button
            type="button"
            variant="subtle"
            size="sm"
            className="rounded-full px-3.5"
            disabled={busy !== null}
            onClick={() => void run("sign-out", signOutAppAccount)}
          >
            {t("settings.signOut")}
          </Button>
          {(account.provider === "apple" || account.provider === "email") && (
            <DeleteAccountButton busy={busy !== null} onDelete={() => void run("delete", deleteAppAccount)} />
          )}
        </div>
      )}
      {failed && <p className="m-0 text-xs text-destructive">{t("shell.license.error.failed")}</p>}
    </div>
  );
}
