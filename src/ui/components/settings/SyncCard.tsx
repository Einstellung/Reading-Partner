import { useEffect, useState } from "react";
import {
  connectGoogleDrive,
  setAutoSyncEnabled,
  signInToGoogle,
  signOutOfGoogle,
  subscribeSyncStatus,
  syncHealth,
  syncNow,
  type SyncStatus,
} from "../../../platform/sync";
import { formatDateTime, useT, type Translate } from "../../../i18n";
import { CARD, CARD_ROW, ROW_HINT, ROW_TITLE } from "./cardStyles";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

function formatSyncTime(ts: number | null, t: Translate): string {
  if (!ts) return t("settings.sync.never");
  const diff = Date.now() - ts;
  if (diff < 60_000) return t("settings.sync.justNow");
  if (diff < 3_600_000) return t("settings.sync.minutesAgo", { count: Math.floor(diff / 60_000) });
  return formatDateTime(ts, { dateStyle: "medium", timeStyle: "short" });
}

// Google Drive sync (docs/13). Data and books live in the user's own Drive; no
// backend. Disabled with a hint until the Google client is configured via env.
export default function SyncCard({
  separateDrive = false,
  flat = false,
}: { separateDrive?: boolean; flat?: boolean } = {}) {
  const t = useT();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeSyncStatus(setStatus), []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e) || t("settings.sync.failed"));
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <div className={flat ? CARD_ROW : CARD} />;
  const signInLabel = t(separateDrive ? "settings.sync.connectDrive" : "settings.sync.signIn");

  const report = syncHealth({ ...status, now: Date.now() });

  if (!status.configured) {
    return (
      <div className={flat ? CARD_ROW : CARD}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0 flex-1 space-y-0.5">
            <span className={ROW_TITLE}>{t("settings.sync.drive")}</span>
            <p className={ROW_HINT}>{t("settings.sync.notConfigured")}</p>
          </div>
          <Button type="button" className="shrink-0 self-start rounded-full px-4 sm:self-center" disabled>
            {signInLabel}
          </Button>
        </div>
      </div>
    );
  }

  if (!status.signedIn) {
    const broken = report.health === "credentials-missing";
    return (
      <div className={flat ? CARD_ROW : CARD}>
        <span className={ROW_TITLE}>{t("settings.sync.drive")}</span>
        {broken ? (
          <p className="m-0 text-sm text-status-warning">
            {report.message} {t("settings.sync.signedOutNote")}
          </p>
        ) : (
          <p className="m-0 text-sm text-faint-foreground">
            {t(separateDrive ? "settings.sync.optionalDrivePitch" : "settings.sync.pitch")}
          </p>
        )}
        <Button
          type="button"
          className="self-start rounded-full px-4"
          disabled={busy}
          onClick={() => run(separateDrive ? connectGoogleDrive : signInToGoogle)}
        >
          {busy ? t("settings.sync.completeInBrowser") : signInLabel}
        </Button>
        {broken && (
          <span className={ROW_HINT}>
            {t("settings.sync.lastSync", { time: formatSyncTime(status.lastSyncAt, t) })}
          </span>
        )}
        {error && <p className="m-0 text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className={flat ? CARD_ROW : CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className={ROW_TITLE}>{t("settings.sync.drive")}</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
          <span className="h-1.5 w-1.5 rounded-full bg-status-success" aria-hidden />
          {status.email ?? t("settings.connected")}
        </span>
      </div>

      <label className="flex cursor-pointer flex-row-reverse items-center justify-between gap-4 py-1">
        <Switch
          checked={status.autoSync}
          disabled={busy}
          onCheckedChange={(v) => void run(() => setAutoSyncEnabled(v === true))}
        />
        <span className="text-[13px] font-normal text-foreground">{t("settings.sync.auto")}</span>
      </label>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-full px-3.5"
          disabled={busy || status.running}
          onClick={() => run(syncNow)}
        >
          {status.running ? t("settings.sync.running") : t("settings.sync.now")}
        </Button>
        {/* Quieter than Sync now beside it, the way sign-out is quieter than
            sign-in on a provider card. */}
        <Button
          type="button"
          variant="subtle"
          size="sm"
          className="rounded-full px-3.5"
          disabled={busy}
          onClick={() => run(signOutOfGoogle)}
        >
          {t(separateDrive ? "settings.sync.disconnectDrive" : "settings.signOut")}
        </Button>
        <span className="ml-auto text-xs text-faint-foreground [font-variant-numeric:tabular-nums]">
          {t("settings.sync.lastSync", { time: formatSyncTime(status.lastSyncAt, t) })}
        </span>
      </div>
      {report.message && (
        <p
          className={`m-0 text-xs ${report.alert === "alert" ? "text-status-warning" : "text-destructive"}`}
        >
          {report.message}
        </p>
      )}
      {error && <p className="m-0 text-xs text-destructive">{error}</p>}
    </div>
  );
}
