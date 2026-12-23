import { useEffect, useRef, useSyncExternalStore } from "react";
import { useT } from "../../../i18n";
import {
  bookPrep,
  type BookPrepRecord,
  type BookPrepService,
} from "../../../reading/session/book-prep";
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

const SHELL =
  "flex w-[min(28rem,100%)] flex-col gap-0 rounded-(--r-window) border-0 bg-popover p-0 shadow-overlay";
const PAD_X = "px-7";

function phaseText(
  record: BookPrepRecord | null,
  t: ReturnType<typeof useT>,
): string {
  switch (record?.phase) {
    case "extracting":
      return t("shell.bookPrep.phaseExtracting");
    case "chapters":
      return t("shell.bookPrep.phaseChapters", {
        done: record.doneChapters,
        total: Math.max(record.totalChapters, record.doneChapters),
      });
    case "overview":
      return t("shell.bookPrep.phaseOverview");
    case "audiobook":
      return t("shell.bookPrep.phaseAudiobook");
    default:
      return t("shell.bookPrep.phasePlan");
  }
}

function progressPercent(record: BookPrepRecord | null): number | null {
  if (!record || record.phase === "extracting" || record.phase === "plan") {
    return null;
  }
  if (record.phase === "audiobook") return 97;
  if (record.phase === "overview") return 93;
  if (record.totalChapters <= 0) return null;
  return Math.min(90, Math.max(8, Math.round((record.doneChapters / record.totalChapters) * 88)));
}

/**
 * Global dialog host for unified Lesson/Audiobook background preparation:
 * post-import confirmation, progress overlay, failure notice, and ready toast.
 */
export default function BookPrepGate({
  service = bookPrep,
  onReadyToast,
}: {
  service?: BookPrepService;
  onReadyToast?: (message: string) => void;
}) {
  const t = useT();
  const snap = useSyncExternalStore(
    service.subscribe,
    service.getSnapshot,
    service.getSnapshot,
  );
  const seenNoticeRef = useRef<number>(0);

  useEffect(() => {
    const notice = snap.lastReadyNotice;
    if (!notice || notice.id === seenNoticeRef.current) return;
    seenNoticeRef.current = notice.id;
    onReadyToast?.(t("shell.bookPrep.readyToast", { title: notice.bookTitle }));
  }, [onReadyToast, snap.lastReadyNotice, t]);

  const { modal } = snap;
  if (modal.kind === "none") return null;

  const activeRecord = snap.records[modal.bookId] ?? null;
  const percent = modal.kind === "progress" ? progressPercent(activeRecord) : null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) service.dismissModal();
      }}
    >
      <DialogContent className={SHELL} overlayClassName="bg-black/20">
        {modal.kind === "import-prompt" && (
          <>
            <DialogHeader className={cn("pb-3 pt-7 text-left sm:text-left", PAD_X)}>
              <DialogTitle className="text-headline leading-snug">
                {t("shell.bookPrep.importTitle", { title: modal.bookTitle })}
              </DialogTitle>
              <DialogDescription className="pt-1 text-body leading-relaxed">
                {t("shell.bookPrep.importDesc")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className={cn("flex-row justify-end gap-1.5 pb-7 pt-4 sm:gap-1.5", PAD_X)}>
              <Button
                type="button"
                variant="ghost"
                size="capsule"
                className="text-muted-foreground can-hover:hover:text-foreground"
                onClick={() => service.dismissModal()}
              >
                {t("shell.bookPrep.importLater")}
              </Button>
              <Button
                type="button"
                variant="cta"
                size="capsule"
                onClick={() => service.confirmImportPrompt()}
              >
                {t("shell.bookPrep.importConfirm")}
              </Button>
            </DialogFooter>
          </>
        )}

        {modal.kind === "progress" && (
          <>
            <DialogHeader className={cn("pb-3 pt-7 text-left sm:text-left", PAD_X)}>
              <DialogTitle className="text-headline leading-snug">
                {t("shell.bookPrep.progressTitle", { title: modal.bookTitle })}
              </DialogTitle>
              <DialogDescription className="pt-1 text-caption leading-relaxed">
                {phaseText(activeRecord, t)}
              </DialogDescription>
            </DialogHeader>
            <div className={cn("flex flex-col gap-3 pb-2 pt-1", PAD_X)}>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent ?? undefined}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    "h-full rounded-full bg-accent-line motion-safe:transition-[width] motion-safe:duration-300",
                    percent === null && "w-1/3 motion-safe:animate-pulse",
                  )}
                  style={percent === null ? undefined : { width: `${percent}%` }}
                />
              </div>
              <p className="m-0 text-caption leading-relaxed text-muted-foreground">
                {t("shell.bookPrep.progressHint")}
              </p>
            </div>
            <DialogFooter className={cn("flex-row justify-end gap-1.5 pb-7 pt-4 sm:gap-1.5", PAD_X)}>
              <Button
                type="button"
                variant="soft"
                size="capsule"
                onClick={() => service.dismissModal()}
              >
                {t("shell.bookPrep.continueReading")}
              </Button>
            </DialogFooter>
          </>
        )}

        {modal.kind === "failed" && (
          <>
            <DialogHeader className={cn("pb-3 pt-7 text-left sm:text-left", PAD_X)}>
              <DialogTitle className="text-headline leading-snug">
                {t("shell.bookPrep.failedTitle", { title: modal.bookTitle })}
              </DialogTitle>
              <DialogDescription className="pt-1 text-body leading-relaxed">
                {t("shell.bookPrep.failedHint")}
              </DialogDescription>
            </DialogHeader>
            <p role="alert" className={cn("m-0 break-words pb-2 text-caption text-destructive", PAD_X)}>
              {modal.error}
            </p>
            <DialogFooter className={cn("flex-row justify-end gap-1.5 pb-7 pt-4 sm:gap-1.5", PAD_X)}>
              <Button
                type="button"
                variant="ghost"
                size="capsule"
                className="text-muted-foreground can-hover:hover:text-foreground"
                onClick={() => service.dismissModal()}
              >
                {t("shell.bookPrep.dismiss")}
              </Button>
              <Button
                type="button"
                variant="cta"
                size="capsule"
                onClick={() => service.retryFromModal()}
              >
                {t("shell.bookPrep.retry")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
