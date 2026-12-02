// The sign-in screen (docs/platform/713): Lumen needs an account. Google runs
// the same sign-in as Settings › AI & sync.

import { useState } from "react";
import { useT } from "../../../i18n";
import type { IdTokenProvider } from "../../../platform/account/supabase";
import type { LicenseGate } from "../../../platform/license/gate";
import { Button } from "../ui/button";
import { LicensePage } from "./LicensePage";
import { actionErrorKey } from "./license-text";

export function SignInScreen({
  gate,
  googleAvailable = true,
  appleAvailable = false,
}: {
  gate: LicenseGate;
  googleAvailable?: boolean;
  appleAvailable?: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState<IdTokenProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (provider: IdTokenProvider) => {
    setBusy(provider);
    setError(null);
    const result = await gate.signIn(provider);
    setBusy(null);
    if (!result.ok) {
      const key = actionErrorKey(result.error);
      if (key) setError(t(key));
    }
  };

  return (
    <LicensePage
      title={t("shell.license.signIn.title")}
      body={t(appleAvailable ? "shell.license.signIn.withAppleBody" : "shell.license.signIn.body")}
    >
      {googleAvailable && (
        <Button size="lg" disabled={busy !== null} onClick={() => void signIn("google")}>
          {busy === "google" ? t("shell.license.signIn.inBrowser") : t("shell.license.signIn.google")}
        </Button>
      )}
      {appleAvailable && (
        <Button size="lg" variant={googleAvailable ? "outline" : "default"} disabled={busy !== null} onClick={() => void signIn("apple")}>
          {t("shell.license.signIn.apple")}
        </Button>
      )}
      {error && <p className="m-0 text-sm text-destructive">{error}</p>}
    </LicensePage>
  );
}
