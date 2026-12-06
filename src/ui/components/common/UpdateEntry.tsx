// The desktop self-update's one entry (docs/76): a pill at the top right, on
// the home sheet and in the reader's bar, once a check has found a newer
// version. It opens a dialog with what changed since the running version and
// an Update button; from there the dialog shows the download, which carries on
// with the dialog hidden while the pill shows its percentage. Off the desktop
// the updater never starts, the state stays "none", and nothing renders.

import { useState } from "react";
import { formatDateTime, useT, type Translate } from "../../../i18n";
import { parseVersion, RELEASES_PAGE, splitReleaseItem, type ReleaseNote } from "../../../platform/app/release-notes";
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
        variant="notice"
        size="float-capsule"
        className={cn("flex-none gap-1.5 pl-3 pr-3.5 [font-variant-numeric:tabular-nums]", props.className)}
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

// The dialog's shell, after the home sheet rather than a stock box: no outline,
// the window radius, a wide soft shadow, and a light warm veil behind it
// instead of the default black one. The parts inside are set apart by space.
const SHELL =
  "flex w-[min(34rem,100%)] flex-col gap-0 rounded-(--r-window) border-0 bg-popover p-0 shadow-[0_28px_80px_-20px_rgb(46_40_30/0.22),0_2px_8px_rgb(46_40_30/0.05)]";
const VEIL = "bg-[rgb(46_40_30/0.16)]";
const PAD_X = "px-7";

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
      <DialogContent className={SHELL} overlayClassName={VEIL}>
        {/* Title and subtitle share a baseline and wrap onto two lines when the
            subtitle is a sentence (the progress view). */}
        <DialogHeader className={cn("flex-row flex-wrap items-baseline gap-x-3 gap-y-1 pb-3 pt-7 text-left sm:text-left", PAD_X)}>
          <DialogTitle className="text-[17px] leading-snug">{t("shell.update.title", { version: update.version })}</DialogTitle>
          {notesView ? (
            <DialogDescription className={cn("text-[14px]", !(current && parseVersion(current)) && "invisible")}>
              {t("shell.update.since", { version: current ?? "" })}
            </DialogDescription>
          ) : (
            <DialogDescription className="text-[14px]">
              {t(update.kind === "installing" ? "shell.update.installing" : "shell.update.downloading")}
            </DialogDescription>
          )}
        </DialogHeader>

        {notesView ? (
          <>
            {/* The fades sit inside the padding at both ends, so they only
                show over text once there is text under them to scroll. */}
            <div
              className={cn(
                "min-h-24 max-h-[min(30rem,60dvh)] min-w-0 overflow-y-auto pb-7 pt-5 [mask-image:linear-gradient(transparent,black_1.25rem,black_calc(100%-1.75rem),transparent)]",
                PAD_X,
              )}
            >
              <NotesBody notes={notes} />
            </div>
            {update.error && (
              <p role="alert" className={cn("pt-1 text-[13px] text-destructive", PAD_X)}>
                {t(update.error === "install" ? "shell.update.installFailed" : "shell.update.downloadFailed")}
              </p>
            )}
            <DialogFooter className={cn("flex-row justify-end gap-1 pb-7 pt-1 sm:gap-1", PAD_X)}>
              <Button type="button" variant="ghost" size="capsule" className="text-muted-foreground can-hover:hover:text-foreground" onClick={close}>
                {t("shell.update.later")}
              </Button>
              <Button type="button" variant="cta" size="capsule" onClick={props.onUpdate}>
                {t("shell.update.confirm")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className={cn("pb-2 pt-5", PAD_X)}>
              <Progress update={update} />
            </div>
            <DialogFooter className={cn("flex-row justify-end pb-7 pt-4", PAD_X)}>
              <Button type="button" variant="soft" size="capsule" onClick={close}>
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
    <div className="flex flex-col gap-2.5">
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
      <div className="flex items-baseline justify-between text-[12.5px] text-muted-foreground [font-variant-numeric:tabular-nums]">
        <span>
          {downloading &&
            (update.total
              ? t("shell.update.progressBytes", { received: megabytes(update.received), total: megabytes(update.total) })
              : t("shell.update.progressReceived", { received: megabytes(update.received) }))}
        </span>
        {percent !== null && <span>{percent}%</span>}
      </div>
    </div>
  );
}

function NotesBody({ notes }: { notes: ReturnType<typeof useReleaseNotes>["notes"] }) {
  const t = useT();
  if (notes.kind === "loading") return <p className="text-[14px] text-muted-foreground">{t("shell.update.loading")}</p>;
  if (notes.kind === "failed" || notes.notes.notes.length === 0) {
    return (
      <p className="text-[14px] leading-relaxed text-muted-foreground">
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
    <div className="flex flex-col gap-9">
      {total > shown.length && (
        <p className="-mb-3 text-[12.5px] text-muted-foreground">{t("shell.update.capped", { total, shown: shown.length })}</p>
      )}
      {shown.map((note) => (
        <Release key={note.version} note={note} />
      ))}
    </div>
  );
}

// One version: a quiet label (version, date), its lead paragraph as the
// summary, then the bullets with their lead term in the text colour and the
// rest a step back, so a scan down the left edge reads the terms.
function Release({ note }: { note: ReleaseNote }) {
  const date = note.publishedAt ? new Date(note.publishedAt) : null;
  return (
    <section className="flex flex-col gap-3 text-[14px] leading-[1.6]">
      <h3 className="flex items-baseline gap-2 text-[13px] [font-variant-numeric:tabular-nums]">
        <span className="font-semibold text-foreground">v{note.version}</span>
        {date && !Number.isNaN(date.getTime()) && (
          <span className="text-faint-foreground">{formatDateTime(date, { dateStyle: "medium" })}</span>
        )}
      </h3>
      {note.blocks.map((block, i) => {
        if (block.kind === "list") {
          return (
            <ul key={i} className="flex list-disc flex-col gap-2 pl-4 text-muted-foreground marker:text-faint-foreground/70">
              {block.items.map((item, j) => {
                const { term, text } = splitReleaseItem(item);
                return (
                  <li key={j} className="pl-1">
                    {term && <span className="font-semibold text-foreground">{term}: </span>}
                    {text}
                  </li>
                );
              })}
            </ul>
          );
        }
        if (block.kind === "heading") {
          return (
            <h4 key={i} className="pt-1 font-semibold text-foreground">
              {block.text}
            </h4>
          );
        }
        // A paragraph that opens the body is the version's summary; any later one is body.
        const summary = i === 0;
        return (
          <p key={i} className={summary ? "text-[15px] leading-[1.55] text-foreground" : "text-muted-foreground"}>
            {block.text}
          </p>
        );
      })}
    </section>
  );
}
