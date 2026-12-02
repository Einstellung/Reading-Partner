import { useState } from "react";
import { useT } from "../../../i18n";
import { signInToApple } from "../../../platform/account";
import { deleteAppAccount, signOutAppAccount } from "../../../platform/license";
import { isGoogleConfigured, signInToGoogle } from "../../../platform/sync";
import { DeleteAccountButton } from "../license/DeleteAccountButton";
import { Button } from "../ui/button";
import { CARD } from "./cardStyles";
import { useAppAccount } from "./useAppAccount";

export function LumenAccountCard() {
  const t = useT();
  const account = useAppAccount();
  const [busy, setBusy] = useState<"google" | "apple" | "sign-out" | "delete" | null>(null);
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

  return (
    <div className={CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{t("settings.account.lumen")}</span>
        {account && <span className="min-w-0 truncate text-xs text-[#5fb236]">{account.email ?? t("settings.connected")}</span>}
      </div>
      {account === null && (
        <div className="flex flex-wrap items-center gap-3">
          {isGoogleConfigured() && (
            <Button type="button" disabled={busy !== null} onClick={() => void run("google", signInToGoogle)}>
              {busy === "google" ? t("settings.sync.completeInBrowser") : t("settings.sync.signIn")}
            </Button>
          )}
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void run("apple", apple)}>
            {t("shell.license.signIn.apple")}
          </Button>
        </div>
      )}
      {account && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="subtle" disabled={busy !== null} onClick={() => void run("sign-out", signOutAppAccount)}>
            {t("settings.signOut")}
          </Button>
          {account.provider === "apple" && (
            <DeleteAccountButton busy={busy !== null} onDelete={() => void run("delete", deleteAppAccount)} />
          )}
        </div>
      )}
      {failed && <p className="m-0 text-xs text-destructive">{t("shell.license.error.failed")}</p>}
    </div>
  );
}
