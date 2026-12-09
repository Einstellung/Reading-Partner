import { useState } from "react";
import { useT } from "../../../i18n";
import { signInToApple } from "../../../platform/account";
import { deleteAppAccount, signOutAppAccount } from "../../../platform/license";
import { isGoogleConfigured, signInToGoogle } from "../../../platform/sync";
import { DeleteAccountButton } from "../license/DeleteAccountButton";
import { Button } from "../ui/button";
import { CARD, CARD_ROW, ROW_TITLE } from "./cardStyles";
import { useAppAccount } from "./useAppAccount";

export function LumenAccountCard({ flat = false }: { flat?: boolean } = {}) {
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
    <div className={flat ? CARD_ROW : CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className={ROW_TITLE}>{t("settings.account.lumen")}</span>
        {account && (
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
            <span className="h-1.5 w-1.5 flex-none rounded-full bg-status-success" aria-hidden />
            <span className="min-w-0 truncate">{account.email ?? t("settings.connected")}</span>
          </span>
        )}
      </div>
      {account === null && (
        <div className="flex flex-wrap items-center gap-3">
          {isGoogleConfigured() && (
            <Button type="button" className="rounded-full px-4" disabled={busy !== null} onClick={() => void run("google", signInToGoogle)}>
              {busy === "google" ? t("settings.sync.completeInBrowser") : t("settings.sync.signIn")}
            </Button>
          )}
          <Button type="button" variant="outline" className="rounded-full px-4" disabled={busy !== null} onClick={() => void run("apple", apple)}>
            {t("shell.license.signIn.apple")}
          </Button>
        </div>
      )}
      {account && (
        <div className="flex flex-wrap items-center gap-3">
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
          {account.provider === "apple" && (
            <DeleteAccountButton busy={busy !== null} onDelete={() => void run("delete", deleteAppAccount)} />
          )}
        </div>
      )}
      {failed && <p className="m-0 text-xs text-destructive">{t("shell.license.error.failed")}</p>}
    </div>
  );
}
