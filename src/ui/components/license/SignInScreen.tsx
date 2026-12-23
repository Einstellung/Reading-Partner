// The skippable welcome & sign-in screen (docs/platform/1038): lets users
// sign in with Google, Apple, or Email OTP on first launch (with Terms &
// Privacy notice), or skip directly into reading 1 book locally for free.

import { useState } from "react";
import { useT } from "../../../i18n";
import type { IdTokenProvider } from "../../../platform/account/supabase";
import { openExternal } from "../../../platform/app/external-link";
import { LEGAL_URLS } from "../../../platform/license/config";
import type { LicenseGate } from "../../../platform/license/gate";
import { Button } from "../ui/button";
import { EmailOtpForm } from "./EmailOtpForm";
import { LicensePage } from "./LicensePage";
import { actionErrorKey } from "./license-text";

export function LegalNotice() {
  const t = useT();
  return (
    <p className="m-0 text-center text-xs text-muted-foreground">
      {t("shell.license.legal.prefix")}
      <button
        type="button"
        className="cursor-pointer border-0 bg-transparent p-0 text-xs text-foreground underline"
        onClick={() => openExternal(LEGAL_URLS.terms)}
      >
        {t("shell.license.legal.terms")}
      </button>
      {t("shell.license.legal.and")}
      <button
        type="button"
        className="cursor-pointer border-0 bg-transparent p-0 text-xs text-foreground underline"
        onClick={() => openExternal(LEGAL_URLS.privacy)}
      >
        {t("shell.license.legal.privacy")}
      </button>
      {t("shell.license.legal.suffix")}
    </p>
  );
}

export function SignInScreen({
  gate,
  googleAvailable = true,
  appleAvailable = false,
  emailAvailable = false,
}: {
  gate: LicenseGate;
  googleAvailable?: boolean;
  appleAvailable?: boolean;
  emailAvailable?: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState<IdTokenProvider | "skip" | null>(null);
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

  const skip = async () => {
    setBusy("skip");
    setError(null);
    await gate.dismissWelcome();
    setBusy(null);
  };

  return (
    <LicensePage
      title={t("shell.license.welcome.title")}
      body={t("shell.license.welcome.body")}
    >
      {googleAvailable && (
        <Button size="lg" disabled={busy !== null} onClick={() => void signIn("google")}>
          {busy === "google" ? t("shell.license.signIn.inBrowser") : t("shell.license.signIn.google")}
        </Button>
      )}
      {appleAvailable && (
        <Button
          size="lg"
          variant={googleAvailable ? "outline" : "default"}
          disabled={busy !== null}
          onClick={() => void signIn("apple")}
        >
          {t("shell.license.signIn.apple")}
        </Button>
      )}
      {emailAvailable && (
        <EmailOtpForm
          requestCode={(email) => gate.requestEmailOtp(email)}
          verifyCode={(email, code) => gate.verifyEmailOtp(email, code)}
          disabled={busy !== null}
        />
      )}
      {error && <p className="m-0 text-sm text-destructive">{error}</p>}
      <LegalNotice />
      <Button size="lg" variant="subtle" disabled={busy !== null} onClick={() => void skip()}>
        {t("shell.license.welcome.skip")}
      </Button>
    </LicensePage>
  );
}
