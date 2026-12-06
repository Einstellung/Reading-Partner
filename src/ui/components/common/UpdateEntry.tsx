// The desktop self-update's one entry (docs/76): a pill at the top right, on
// the home sheet and in the reader's bar, once a check has found a newer
// version. It opens a dialog with what changed since the running version and
// an Update button; from there the dialog shows the download, which carries on
// with the dialog hidden while the pill shows its percentage. Off the desktop
// the updater never starts, the state stays "none", and nothing renders.

import { useState } from "react";
import { formatDateTime, useT, type Translate } from "../../../i18n";
import { parseVersion, RELEASES_PAGE, type ReleaseNote } from "../../../platform/app/release-notes";
import { openExternal } from "../../../platform/app/external-link";
import { downloadPercent, megabytes, type UpdateState } from "../../../platform/app/update-policy";
import { IconArrowUp } from "../base/icons";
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
import { useReleaseNotes } from "./useReleaseNotes";

type Active = Exclude<UpdateState, { kind: "none" }>;

function pillLabel(update: Active, t: Translate): string {
  if (update.kind === "available") return t("shell.update.pill");
  const percent = update.kind === "downloading" ? downloadPercent(update.received, update.total) : null;
  return percent === null ? t("shell.update.updating") : t("shell.update.pillProgress", { percent });
}

export default function UpdateEntry(props: {
  update: UpdateState;
  onUpdate: () => void;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (props.update.kind === "none") return null;
  const update = props.update;
  return (
    <>
      <Button
        type="button"
        variant="accent-outline"
        size="chip-capsule"
        className={cn("flex-none gap-1 pl-2.5 pr-3 [font-variant-numeric:tabular-nums]", props.className)}
        title={t("shell.update.title", { version: update.version })}
        onClick={() => setOpen(true)}
      >
        <IconArrowUp size={14} />
        {pillLabel(update, t)}
      </Button>
      <UpdateDialog open={open} onOpenChange={setOpen} update={update} onUpdate={props.onUpdate} />
    </>
  );
}

function UpdateDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  update: Active;
  onUpdate: () => void;
}) {
  const t = useT();
  const { update } = props;
  const notesView = update.kind === "available";
  const { current, notes } = useReleaseNotes(props.open && notesView, update.version);
  const close = () => props.onOpenChange(false);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {/* A column so the notes scroll between a fixed header and footer. The
          width is a `w-*`: max-width belongs to the safe-area utility (docs/30). */}
      <DialogContent className="flex w-[min(34rem,100%)] flex-col gap-0 p-0">
        <DialogHeader className="px-6 pb-4 pt-6 text-left sm:text-left">
          <DialogTitle className="leading-normal">{t("shell.update.title", { version: update.version })}</DialogTitle>
          {notesView ? (
            <DialogDescription className={cn(!(current && parseVersion(current)) && "invisible")}>
              {t("shell.update.since", { version: current ?? "" })}
            </DialogDescription>
          ) : (
            <DialogDescription>
              {t(update.kind === "installing" ? "shell.update.installing" : "shell.update.downloading")}
            </DialogDescription>
          )}
        </DialogHeader>

        {notesView ? (
          <>
            <div className="min-h-24 max-h-[min(30rem,60dvh)] min-w-0 overflow-y-auto border-y px-6 py-4 text-sm leading-relaxed">
              <NotesBody notes={notes} />
            </div>
            {update.error && (
              <p role="alert" className="px-6 pt-3 text-sm text-destructive">
                {t(update.error === "install" ? "shell.update.installFailed" : "shell.update.downloadFailed")}
              </p>
            )}
            <DialogFooter className="px-6 py-4">
              <Button type="button" variant="outline" onClick={close}>
                {t("shell.update.later")}
              </Button>
              <Button type="button" onClick={props.onUpdate}>
                {t("shell.update.confirm")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="border-t px-6 pb-2 pt-5">
              <Progress update={update} />
            </div>
            <DialogFooter className="px-6 py-4">
              <Button type="button" variant="outline" onClick={close}>
                {t("shell.update.hide")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Progress({ update }: { update: Exclude<Active, { kind: "available" }> }) {
  const t = useT();
  const downloading = update.kind === "downloading";
  const percent = downloading ? downloadPercent(update.received, update.total) : 100;
  return (
    <div className="flex flex-col gap-2">
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full rounded-full bg-accent-line motion-safe:transition-[width] motion-safe:duration-300",
            percent === null && "w-1/3 motion-safe:animate-pulse",
          )}
          style={percent === null ? undefined : { width: `${percent}%` }}
        />
      </div>
      <div className="flex items-baseline justify-between text-xs text-muted-foreground [font-variant-numeric:tabular-nums]">
        <span>
          {downloading &&
            (update.total
              ? t("shell.update.progressBytes", { received: megabytes(update.received), total: megabytes(update.total) })
              : t("shell.update.progressReceived", { received: megabytes(update.received) }))}
        </span>
        {percent !== null && <span className="font-medium text-foreground">{percent}%</span>}
      </div>
    </div>
  );
}

function NotesBody({ notes }: { notes: ReturnType<typeof useReleaseNotes>["notes"] }) {
  const t = useT();
  if (notes.kind === "loading") return <p className="text-muted-foreground">{t("shell.update.loading")}</p>;
  if (notes.kind === "failed" || notes.notes.notes.length === 0) {
    return (
      <p className="text-muted-foreground">
        {t(notes.kind === "failed" ? "shell.update.failed" : "shell.update.empty")}{" "}
        <Button
          type="button"
          variant="link"
          size="link"
          className="text-accent-line underline underline-offset-2"
          onClick={() => openExternal(RELEASES_PAGE)}
        >
          {t("shell.update.allReleases")}
        </Button>
      </p>
    );
  }
  const { total, notes: shown } = notes.notes;
  return (
    <div className="flex flex-col gap-6">
      {total > shown.length && (
        <p className="text-xs text-muted-foreground">{t("shell.update.capped", { total, shown: shown.length })}</p>
      )}
      {shown.map((note) => (
        <Release key={note.version} note={note} />
      ))}
    </div>
  );
}

function Release({ note }: { note: ReleaseNote }) {
  const date = note.publishedAt ? new Date(note.publishedAt) : null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-baseline gap-2 text-sm font-semibold text-foreground">
        v{note.version}
        {date && !Number.isNaN(date.getTime()) && (
          <span className="text-xs font-normal text-muted-foreground">{formatDateTime(date, { dateStyle: "medium" })}</span>
        )}
      </h3>
      {note.blocks.map((block, i) =>
        block.kind === "list" ? (
          <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5 marker:text-faint-foreground">
            {block.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : block.kind === "heading" ? (
          <h4 key={i} className="font-medium text-foreground">
            {block.text}
          </h4>
        ) : (
          <p key={i}>{block.text}</p>
        ),
      )}
    </section>
  );
}
