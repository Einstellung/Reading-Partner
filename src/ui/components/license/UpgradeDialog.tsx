// Dismissible upgrade dialog (docs/platform/1038): shown when a free user
// with 1 active book tries to import another book, or from Settings.

import { useState } from "react";
import { useT } from "../../../i18n";
import type { IdTokenProvider } from "../../../platform/account/supabase";
import { LIFETIME_PRICE } from "../../../platform/license/config";
import { upgradeActions } from "../../../platform/license/decide";
import type { ActionResult, LicenseGate } from "../../../platform/license/gate";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { OVERLAY_Z, OverlaySurface } from "../ui/overlay";
import { EmailOtpForm } from "./EmailOtpForm";
import { LegalNotice } from "./SignInScreen";
import { actionErrorKey, actionLabelKey, upgradeNoteKey } from "./license-text";

export function UpgradeDialog({
  gate,
  userId,
  googleAvailable = true,
  appleAvailable = false,
  emailAvailable = false,
}: {
  gate: LicenseGate;
  userId: string | null;
  googleAvailable?: boolean;
  appleAvailable?: boolean;
  emailAvailable?: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [signingIn, setSigningIn] = useState<IdTokenProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path] = useState(gate.purchasePath);
  const [checkoutOpened, setCheckoutOpened] = useState(false);
  const note = userId !== null ? upgradeNoteKey(path, checkoutOpened) : null;

  const run = async (action: () => Promise<ActionResult>): Promise<ActionResult> => {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      const key = actionErrorKey(result.error);
      if (key) setError(t(key));
    }
    return result;
  };

  const signIn = async (provider: IdTokenProvider) => {
    setSigningIn(provider);
    setError(null);
    const result = await gate.signIn(provider);
    setSigningIn(null);
    if (!result.ok) {
      const key = actionErrorKey(result.error);
      if (key) setError(t(key));
    }
  };

  const buy = async () => {
    const result = await run(gate.buy);
    if (result.ok && path === "web") setCheckoutOpened(true);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) gate.closeUpgrade();
      }}
    >
      <OverlaySurface layer="lock">
        <DialogContent className={OVERLAY_Z.lock}>
          <DialogHeader>
            <DialogTitle>{t("shell.license.upgrade.title")}</DialogTitle>
            <DialogDescription>{t("shell.license.upgrade.body")}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            {userId === null ? (
              <>
                <p className="m-0 text-sm text-muted-foreground">
                  {t("shell.license.upgrade.signInFirst")}
                </p>
                {googleAvailable && (
                  <Button
                    size="lg"
                    disabled={signingIn !== null || busy}
                    onClick={() => void signIn("google")}
                  >
                    {signingIn === "google"
                      ? t("shell.license.signIn.inBrowser")
                      : t("shell.license.signIn.google")}
                  </Button>
                )}
                {appleAvailable && (
                  <Button
                    size="lg"
                    variant={googleAvailable ? "outline" : "default"}
                    disabled={signingIn !== null || busy}
                    onClick={() => void signIn("apple")}
                  >
                    {t("shell.license.signIn.apple")}
                  </Button>
                )}
                {emailAvailable && (
                  <EmailOtpForm
                    requestCode={(email) => gate.requestEmailOtp(email)}
                    verifyCode={(email, code) => gate.verifyEmailOtp(email, code)}
                    disabled={signingIn !== null || busy}
                  />
                )}
                <LegalNotice />
              </>
            ) : (
              <>
                {note && <p className="m-0 text-sm">{t(note)}</p>}
                {upgradeActions(path, checkoutOpened).map((action) => {
                  switch (action) {
                    case "buy":
                      return (
                        <Button key={action} size="lg" disabled={busy} onClick={() => void buy()}>
                          {t("shell.license.buy", { price: LIFETIME_PRICE })}
                        </Button>
                      );
                    case "restore":
                      return (
                        <Button
                          key={action}
                          size="lg"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void run(gate.restore)}
                        >
                          {t(actionLabelKey(action))}
                        </Button>
                      );
                    case "refresh":
                      return (
                        <Button
                          key={action}
                          size="lg"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void run(gate.refresh)}
                        >
                          {t(actionLabelKey(action))}
                        </Button>
                      );
                  }
                })}
              </>
            )}

            {error && <p className="m-0 text-sm text-destructive">{error}</p>}
            <Button
              size="lg"
              variant="subtle"
              disabled={busy || signingIn !== null}
              onClick={() => gate.closeUpgrade()}
            >
              {t("shell.license.upgrade.notNow")}
            </Button>
          </div>
        </DialogContent>
      </OverlaySurface>
    </Dialog>
  );
}
