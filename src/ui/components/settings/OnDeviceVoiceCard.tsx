import { useEffect, useRef, useState } from "react";
import { ttsEngineBridge } from "../../../ai/voice";
import type { TtsEngineBridge, TtsEnginesStatus } from "../../../ai/voice/tts-engine";
import { useT } from "../../../i18n";
import { Button } from "../ui/button";
import { CARD, CARD_ROW, ROW_HINT, ROW_TITLE } from "./cardStyles";
import { createVoicePoller, isCallVoice, voiceRowView, type VoicePoller } from "./on-device-voice";

// The voice output card on iOS (and Voice call card on Android): downloads the
// latest MOSS-TTS-Nano pack once, checks Hugging Face for newer weights, and
// lets users replace an older/legacy pack with a single click.
export default function OnDeviceVoiceCard({
  bridge = ttsEngineBridge,
  flat = false,
}: {
  bridge?: TtsEngineBridge;
  flat?: boolean;
}) {
  const t = useT();
  const [status, setStatus] = useState<TtsEnginesStatus | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const poller = useRef<VoicePoller | null>(null);

  useEffect(() => {
    const p = createVoicePoller(bridge, setStatus, setStartError);
    poller.current = p;
    p.kick();
    return () => p.stop();
  }, [bridge]);

  const download = async () => {
    setStartError(null);
    setStarting(true);
    await poller.current?.start();
    setStarting(false);
  };

  const view = voiceRowView(status, { startError, starting });
  const call = isCallVoice();

  return (
    <div className={flat ? CARD_ROW : CARD}>
      <div className="flex items-center justify-between gap-3">
        <span className={ROW_TITLE}>{t("settings.optional.onDeviceVoice")}</span>
        {view.kind === "idle" && (
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={download}>
            {view.resumable
              ? t("settings.optional.onDeviceVoiceResume", { percent: view.percent })
              : t("settings.optional.onDeviceVoiceDownload")}
          </Button>
        )}
        {view.kind === "starting" && (
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" disabled>
            {t("settings.optional.onDeviceVoiceStarting")}
          </Button>
        )}
        {view.kind === "update-available" && (
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={download}>
            {t("settings.optional.onDeviceVoiceReplace")}
          </Button>
        )}
        {view.kind === "failed" && (
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={download}>
            {t("settings.optional.onDeviceVoiceRetry")}
          </Button>
        )}
        {view.kind === "ready" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
            <span className="h-1.5 w-1.5 rounded-full bg-status-success" aria-hidden />
            {t("settings.optional.onDeviceVoiceReady")}
          </span>
        )}
        {view.kind === "downloading" && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {t("settings.optional.onDeviceVoiceProgress", {
              percent: view.percent,
              have: view.haveMB,
              total: view.totalMB,
            })}
          </span>
        )}
      </div>

      {view.kind === "downloading" && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={view.percent}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-accent-line" style={{ width: `${view.percent}%` }} />
        </div>
      )}

      <p className={ROW_HINT}>
        {view.kind === "ready"
          ? t(call ? "settings.optional.onDeviceVoiceCallHint" : "settings.optional.onDeviceVoiceHint")
          : view.kind === "update-available"
            ? t("settings.optional.onDeviceVoiceUpdateHint", { mb: view.updateMB })
            : t(call ? "settings.optional.onDeviceVoiceCallSize" : "settings.optional.onDeviceVoiceSize", {
                mb: view.totalMB,
              })}
      </p>

      {view.kind === "failed" && (
        <p className="m-0 text-xs text-destructive">
          {t("settings.optional.onDeviceVoiceFailed", { percent: view.percent })}
          <span className="block break-words text-faint-foreground">{view.error}</span>
        </p>
      )}
    </div>
  );
}
