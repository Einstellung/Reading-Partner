import { useState, type FormEvent } from "react";
import { useT } from "../../../i18n";
import type {
  EmailOtpRequestResult,
  EmailOtpVerifyResult,
} from "../../../platform/account/email";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function requestErrorKey(error: Extract<EmailOtpRequestResult, { ok: false }>["error"]) {
  switch (error) {
    case "invalid-email":
      return "shell.license.email.invalidEmail" as const;
    case "rate-limited":
      return "shell.license.email.rateLimited" as const;
    case "unavailable":
      return "shell.license.error.unavailable" as const;
    case "failed":
      return "shell.license.error.failed" as const;
  }
}

function verifyErrorKey(error: Extract<EmailOtpVerifyResult, { ok: false }>["error"]) {
  switch (error) {
    case "invalid-code":
      return "shell.license.email.invalidCode" as const;
    case "cancelled":
      return null;
    case "unavailable":
      return "shell.license.error.unavailable" as const;
    case "failed":
      return "shell.license.error.failed" as const;
  }
}

export function EmailOtpForm({
  requestCode,
  verifyCode,
  disabled = false,
  compact = false,
  onSuccess,
}: {
  requestCode: (email: string) => Promise<EmailOtpRequestResult>;
  verifyCode: (email: string, code: string) => Promise<EmailOtpVerifyResult>;
  disabled?: boolean;
  compact?: boolean;
  onSuccess?: () => void;
}) {
  const t = useT();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isDisabled = disabled || busy !== null;
  const buttonSize = compact ? "default" : "lg";

  const sendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy("send");
    setError(null);
    try {
      const result = await requestCode(email);
      if (!result.ok) {
        setError(t(requestErrorKey(result.error)));
        return;
      }
      setStep("code");
      setCode("");
    } catch {
      setError(t("shell.license.error.failed"));
    } finally {
      setBusy(null);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("verify");
    setError(null);
    try {
      const result = await verifyCode(email, code);
      if (!result.ok) {
        const key = verifyErrorKey(result.error);
        if (key) setError(t(key));
        return;
      }
      onSuccess?.();
    } catch {
      setError(t("shell.license.error.failed"));
    } finally {
      setBusy(null);
    }
  };

  if (step === "code") {
    return (
      <form noValidate className="flex flex-col gap-2.5" onSubmit={(e) => void submitCode(e)}>
        <p className="m-0 text-xs text-muted-foreground">
          {t("shell.license.email.codeSent", { email: email.trim() })}
        </p>
        <div className={cn("flex gap-2", compact ? "flex-row items-center" : "flex-col")}>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={t("shell.license.email.codePlaceholder")}
            aria-label={t("shell.license.email.codePlaceholder")}
            value={code}
            disabled={isDisabled}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" size={buttonSize} disabled={isDisabled}>
            {busy === "verify" ? t("shell.license.email.verifying") : t("shell.license.email.verify")}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground underline hover:text-foreground disabled:opacity-50"
            disabled={isDisabled}
            onClick={() => void sendCode()}
          >
            {busy === "send" ? t("shell.license.email.sending") : t("shell.license.email.resend")}
          </button>
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground underline hover:text-foreground disabled:opacity-50"
            disabled={isDisabled}
            onClick={() => {
              setStep("email");
              setCode("");
              setError(null);
            }}
          >
            {t("shell.license.email.changeEmail")}
          </button>
        </div>
        {error && <p className="m-0 text-xs text-destructive">{error}</p>}
      </form>
    );
  }

  return (
    <form noValidate className="flex flex-col gap-2.5" onSubmit={(e) => void sendCode(e)}>
      <div className={cn("flex gap-2", compact ? "flex-row items-center" : "flex-col")}>
        <Input
          type="email"
          autoComplete="email"
          placeholder={t("shell.license.email.placeholder")}
          aria-label={t("shell.license.email.placeholder")}
          value={email}
          disabled={isDisabled}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" size={buttonSize} variant={compact ? "outline" : "outline"} disabled={isDisabled}>
          {busy === "send" ? t("shell.license.email.sending") : t("shell.license.email.send")}
        </Button>
      </div>
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
    </form>
  );
}
