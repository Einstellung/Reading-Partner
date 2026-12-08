import { useEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type DeviceCodeState, type ProviderInfo } from "../../../ai";
import { useT } from "../../../i18n";
import { isIOS } from "../../../platform/app/platform";
import { CARD, CARD_ROW, ROW_HINT, ROW_TITLE } from "./cardStyles";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

// The inline "or do it the other way" links under the sign-in button.
const LINK = "self-start text-xs text-accent-line can-hover:hover:underline";

// Subscription-OAuth provider card (OpenAI ChatGPT). Desktop keeps the
// loopback-capture flow as the primary button with a "Sign in with a code"
// secondary entry (also handy as a desktop test/fallback route). On iOS there is
// no loopback listener, so the code flow is promoted to the primary button and
// loopback is hidden. The code flow is the device-code one, with a
// paste-the-URL fallback (`manualStart`, then `loginWithManualCode`) when the
// account has device sign-in disabled.
export default function OAuthCard({
  name,
  signInLabel,
  provider,
  login,
  loginWithManualCode,
  logout,
  runDeviceCode,
  manualStart,
  onChanged,
  onActivated,
  flat = false,
}: {
  name: string;
  signInLabel: string;
  provider?: ProviderInfo;
  login: () => Promise<void>;
  loginWithManualCode: (input: string) => Promise<void>;
  logout: () => Promise<void>;
  runDeviceCode: (o: {
    onState: (s: DeviceCodeState) => void;
    signal?: AbortSignal;
  }) => Promise<void>;
  manualStart: () => Promise<void>;
  onChanged: () => void;
  onActivated: () => void;
  flat?: boolean;
}) {
  const t = useT();
  const ios = isIOS();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // idle: entry buttons; paste: show the code input; device: device-code flow.
  const [mode, setMode] = useState<"idle" | "paste" | "device">("idle");
  const [code, setCode] = useState("");
  const [device, setDevice] = useState<DeviceCodeState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Loopback login (desktop primary). On failure the browser already shows the
  // code/redirect, so drop straight into the paste input reusing that attempt's
  // pending PKCE — no fresh manualStart (docs/05).
  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await login();
      onActivated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("settings.oauth.signInFailed"));
      setMode("paste");
    } finally {
      setBusy(false);
    }
  };

  // Open the paste input, arming a fresh attempt (opens the authorize page).
  const startPaste = async () => {
    setBusy(true);
    setError(null);
    try {
      await manualStart();
      setMode("paste");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("settings.oauth.openFailed"));
    } finally {
      setBusy(false);
    }
  };

  // Run the device-code flow. runDeviceCode never rejects; it reports every
  // outcome through onState.
  const startDevice = () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setMode("device");
    setDevice({ status: "starting" });
    void runDeviceCode({
      signal: controller.signal,
      onState: (s) => {
        setDevice(s);
        if (s.status === "success") onActivated();
        else if (s.status === "cancelled") {
          setMode("idle");
          setDevice(null);
        }
      },
    });
  };

  const submitCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await loginWithManualCode(code);
      setMode("idle");
      setCode("");
      onActivated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("settings.oauth.invalidCode"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={flat ? CARD_ROW : CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className={ROW_TITLE}>{name}</span>
        {provider?.configured && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
            <span className="h-1.5 w-1.5 rounded-full bg-status-success" aria-hidden />
            {t("settings.connected")}
          </span>
        )}
      </div>
      {provider?.configured ? (
        <Button
          type="button"
          variant="subtle"
          size="sm"
          className="self-start rounded-full px-3.5"
          onClick={async () => {
            await logout();
            onChanged();
          }}
        >
          {t("settings.signOut")}
        </Button>
      ) : (
        <>
          {ios ? (
            // No loopback on iOS: the code flow is the primary action.
            mode === "idle" && (
              <Button type="button" variant="soft" size="capsule" className="self-start" disabled={busy} onClick={startDevice}>
                {busy ? t("settings.oauth.opening") : signInLabel}
              </Button>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="soft" size="capsule" disabled={busy} onClick={signIn}>
                {busy ? t("settings.oauth.completeInBrowser") : signInLabel}
              </Button>
              {mode === "idle" && (
                <Button type="button" variant="link" size="link" className={LINK} disabled={busy} onClick={startDevice}>
                  {t("settings.oauth.withCode")}
                </Button>
              )}
            </div>
          )}

          {mode === "device" && (
            <DeviceCodePanel
              state={device}
              onOpen={(uri) => void openUrl(uri)}
              onCancel={() => abortRef.current?.abort()}
              onPaste={() => void startPaste()}
              onRetry={startDevice}
            />
          )}

          {mode === "paste" && (
            <div className="flex flex-col gap-1.5">
              <div className="flex gap-2">
                <Input
                  placeholder={t("settings.oauth.pastePlaceholder")}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <Button type="button" variant="soft" size="capsule" className="h-auto flex-none" disabled={busy || !code.trim()} onClick={submitCode}>
                  {t("settings.oauth.submit")}
                </Button>
              </div>
              <p className={ROW_HINT}>{t("settings.oauth.pasteHint")}</p>
            </div>
          )}

          <p className={ROW_HINT}>{t("settings.oauth.signsOutOthers")}</p>
        </>
      )}
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
    </div>
  );
}

// The OpenAI device-code sub-panel: shows the user code and verification link
// while polling, and the not-enabled / failed outcomes.
function DeviceCodePanel({
  state,
  onOpen,
  onCancel,
  onPaste,
  onRetry,
}: {
  state: DeviceCodeState | null;
  onOpen: (uri: string) => void;
  onCancel: () => void;
  onPaste: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  if (!state || state.status === "starting") {
    return <p className="m-0 text-xs text-faint-foreground">{t("settings.oauth.requestingCode")}</p>;
  }
  if (state.status === "awaiting") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="rounded-md border border-border px-3 py-1.5 font-mono text-lg tracking-widest">
            {state.userCode}
          </span>
          <Button type="button" variant="outline" onClick={() => onOpen(state.verificationUri)}>
            {t("settings.oauth.openPage")}
          </Button>
        </div>
        <p className="m-0 text-xs text-faint-foreground">
          {t("settings.oauth.enterCode", { url: state.verificationUri })}
        </p>
        <Button type="button" variant="link" size="link" className={LINK} onClick={onCancel}>
          {t("settings.oauth.cancel")}
        </Button>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-xs text-destructive">{state.message}</p>
        <div className="flex gap-3">
          {state.canPaste && (
            <Button type="button" variant="link" size="link" className={LINK} onClick={onPaste}>
              {t("settings.oauth.pasteInstead")}
            </Button>
          )}
          <Button type="button" variant="link" size="link" className={LINK} onClick={onRetry}>
            {t("settings.oauth.tryAgain")}
          </Button>
        </div>
      </div>
    );
  }
  // success is transient (the card re-renders as connected); cancelled resets to
  // idle in the parent. Nothing to draw here.
  return null;
}
