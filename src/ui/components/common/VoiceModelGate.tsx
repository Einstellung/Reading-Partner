import { useSyncExternalStore } from "react";
import { useT } from "../../../i18n";
import { voiceReadiness, type VoiceReadinessController, type VoiceReadinessSnapshot } from "../../../voice";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { OVERLAY_Z } from "../ui/overlay";

const SHELL =
  "flex w-[min(28rem,100%)] flex-col gap-0 rounded-(--r-window) border-0 bg-popover p-0 shadow-overlay";
const VEIL = "bg-[rgb(46_40_30/0.16)]";
const PAD_X = "px-7";

function promptDescriptionKey(snap: VoiceReadinessSnapshot) {
  if (snap.source === "call") {
    return snap.includesListening ? "shell.voiceGate.descCallAndroid" : "shell.voiceGate.descCall";
  }
  return "shell.voiceGate.descAudiobook";
}

function dialogTitleKey(snap: VoiceReadinessSnapshot) {
  switch (snap.phase) {
    case "starting":
    case "downloading":
      return "shell.voiceGate.titleDownloading";
    case "failed":
      return "shell.voiceGate.titleFailed";
    case "ready":
      return "shell.voiceGate.titleReady";
    default:
      return "shell.voiceGate.titlePrompt";
  }
}

export default function VoiceModelGate({
  controller = voiceReadiness,
}: {
  controller?: VoiceReadinessController;
}) {
  const t = useT();
  const snap = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  if (snap.phase === "idle") return null;

  const downloading = snap.phase === "starting" || snap.phase === "downloading";

  return (
    <>
      <Dialog
        open={snap.dialogOpen}
        onOpenChange={(open) => {
          if (!open) controller.cancelPrompt();
        }}
      >
        <DialogContent className={SHELL} overlayClassName={VEIL}>
          <DialogHeader className={cn("pb-3 pt-7 text-left sm:text-left", PAD_X)}>
            <DialogTitle className="text-[17px] leading-snug">
              {t(dialogTitleKey(snap))}
            </DialogTitle>
            {snap.phase === "prompt" && (
              <DialogDescription className="pt-1 text-[14px] leading-relaxed">
                {t(promptDescriptionKey(snap), { mb: snap.totalMB })}
              </DialogDescription>
            )}
            {snap.phase === "failed" && (
              <DialogDescription className="pt-1 text-[14px] leading-relaxed">
                {t("shell.voiceGate.failedHint", { percent: snap.percent })}
              </DialogDescription>
            )}
          </DialogHeader>

          {downloading && (
            <div className={cn("flex flex-col gap-3 pb-2 pt-2", PAD_X)}>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={snap.percent}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    "h-full rounded-full bg-accent-line motion-safe:transition-[width] motion-safe:duration-300",
                    snap.phase === "starting" && "w-1/4 motion-safe:animate-pulse",
                  )}
                  style={snap.phase === "starting" ? undefined : { width: `${snap.percent}%` }}
                />
              </div>
              <div className="flex items-baseline justify-between text-[12.5px] text-muted-foreground [font-variant-numeric:tabular-nums]">
                <span>
                  {snap.phase === "starting"
                    ? t("shell.voiceGate.starting")
                    : t("shell.voiceGate.progress", {
                        percent: snap.percent,
                        have: snap.haveMB,
                        total: snap.totalMB,
                      })}
                </span>
              </div>
              <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
                {t("shell.voiceGate.backgroundHint")}
              </p>
            </div>
          )}

          {snap.phase === "failed" && snap.error && (
            <p role="alert" className={cn("m-0 break-words pb-2 text-[13px] text-destructive", PAD_X)}>
              {snap.error}
            </p>
          )}

          <DialogFooter className={cn("flex-row justify-end gap-1.5 pb-7 pt-4 sm:gap-1.5", PAD_X)}>
            {snap.phase === "prompt" && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="capsule"
                  className="text-muted-foreground can-hover:hover:text-foreground"
                  onClick={() => controller.cancelPrompt()}
                >
                  {t("shell.action.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="cta"
                  size="capsule"
                  onClick={() => void controller.startDownload()}
                >
                  {snap.resumable
                    ? t("shell.voiceGate.resume", { percent: snap.percent })
                    : t("shell.voiceGate.download")}
                </Button>
              </>
            )}

            {downloading && (
              <Button
                type="button"
                variant="soft"
                size="capsule"
                onClick={() => controller.minimize()}
              >
                {t("shell.voiceGate.hide")}
              </Button>
            )}

            {snap.phase === "failed" && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="capsule"
                  className="text-muted-foreground can-hover:hover:text-foreground"
                  onClick={() => controller.dismiss()}
                >
                  {t("shell.action.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="cta"
                  size="capsule"
                  onClick={() => void controller.startDownload()}
                >
                  {t("shell.voiceGate.retry")}
                </Button>
              </>
            )}

            {snap.phase === "ready" && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="capsule"
                  className="text-muted-foreground can-hover:hover:text-foreground"
                  onClick={() => controller.dismiss()}
                >
                  {t("shell.action.dismiss")}
                </Button>
                <Button
                  type="button"
                  variant="cta"
                  size="capsule"
                  onClick={() => controller.continuePending()}
                >
                  {t("shell.voiceGate.continue")}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {snap.minimized && !snap.dialogOpen && (
        <div
          className={`pointer-events-none fixed inset-x-0 bottom-4 pb-safe ${OVERLAY_Z.floating} flex justify-center px-4`}
        >
          <div className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full border border-border bg-card/95 px-4 py-2 text-sm text-card-foreground shadow-overlay backdrop-blur [font-variant-numeric:tabular-nums]">
            {downloading && (
              <button
                type="button"
                className="flex items-center gap-2.5 text-left"
                onClick={() => controller.expand()}
              >
                <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className={cn(
                      "block h-full rounded-full bg-accent-line",
                      snap.phase === "starting" && "w-1/3 motion-safe:animate-pulse",
                    )}
                    style={snap.phase === "starting" ? undefined : { width: `${snap.percent}%` }}
                  />
                </span>
                <span className="truncate text-[13px]">
                  {snap.phase === "starting"
                    ? t("shell.voiceGate.pillStarting")
                    : t("shell.voiceGate.pillDownloading", { percent: snap.percent })}
                </span>
              </button>
            )}

            {snap.phase === "ready" && (
              <>
                <span className="h-2 w-2 shrink-0 rounded-full bg-status-success" aria-hidden />
                <span className="truncate text-[13px]">{t("shell.voiceGate.pillReady")}</span>
                {snap.hasPendingAction && (
                  <Button
                    type="button"
                    variant="cta"
                    size="sm"
                    className="h-7 rounded-full px-3 text-xs"
                    onClick={() => controller.continuePending()}
                  >
                    {t("shell.voiceGate.continue")}
                  </Button>
                )}
                <button
                  type="button"
                  className="shrink-0 text-muted-foreground can-hover:hover:text-foreground"
                  onClick={() => controller.dismiss()}
                  aria-label={t("shell.action.dismiss")}
                >
                  ×
                </button>
              </>
            )}

            {snap.phase === "failed" && (
              <>
                <span className="h-2 w-2 shrink-0 rounded-full bg-destructive" aria-hidden />
                <button
                  type="button"
                  className="truncate text-[13px] text-destructive"
                  onClick={() => controller.expand()}
                >
                  {t("shell.voiceGate.pillFailed")}
                </button>
                <button
                  type="button"
                  className="shrink-0 text-muted-foreground can-hover:hover:text-foreground"
                  onClick={() => controller.dismiss()}
                  aria-label={t("shell.action.dismiss")}
                >
                  ×
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
