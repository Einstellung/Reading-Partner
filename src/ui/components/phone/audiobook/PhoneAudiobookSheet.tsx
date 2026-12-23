// The phone lecture's one sheet, off the bottom edge like the reader's outline
// (PhoneContentsSheet.tsx): the acts, to move between them, and the board of
// the act being told, which on the iPad stands beside the lecture and on a
// phone has no room to. Opened from the bars and from the board hint.
//
// A Radix dialog through ui/dialog.tsx, so it takes the app's layer, its safe
// area and its layer registration without restating any of them (docs/30).

import { cn } from "../../lib/utils";
import { Button } from "../../ui/button";
import { Dialog, DialogClose, DialogSheetContent, DialogTitle } from "../../ui/dialog";
import { BlackboardPane } from "../../audiobook/BlackboardPane";
import { useAudiobookText } from "../../audiobook/i18n";
import type { AudiobookAct, AudiobookLecture } from "../../audiobook/types";
import type { PhoneAudiobookSheetTab } from "./phone-audiobook-chrome";

const TABS: readonly PhoneAudiobookSheetTab[] = ["acts", "board"];

export default function PhoneAudiobookSheet(props: {
  open: boolean;
  tab: PhoneAudiobookSheetTab;
  onTabChange: (tab: PhoneAudiobookSheetTab) => void;
  onOpenChange: (open: boolean) => void;
  lecture: AudiobookLecture;
  activeActIndex: number;
  activeCardId?: string;
  activeChainStepId?: string;
  playing: boolean;
  generating: boolean;
  onSeekAct: (actIndex: number) => void;
  onJumpPage: (page: number) => void;
}) {
  const tr = useAudiobookText();
  const close = () => props.onOpenChange(false);
  const activeAct = props.lecture.acts[props.activeActIndex] ?? null;
  const tabLabel = (tab: PhoneAudiobookSheetTab) =>
    tab === "acts" ? tr("audiobook.phone.tabActs", "幕次") : tr("audiobook.phone.tabBoard", "黑板");

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogSheetContent
        aria-describedby={undefined}
        data-audiobook="phone-sheet"
        // One height for both tabs, so switching never moves the sheet's edge.
        className="flex flex-col overflow-hidden"
        style={{ height: "85dvh" }}
      >
        <DialogTitle className="sr-only">{tr("audiobook.phone.contents", "目录")}</DialogTitle>
        <div className="flex min-h-12 flex-none items-center justify-between gap-2 border-b border-border-subtle py-1 pr-1 pl-3">
          <div
            role="tablist"
            aria-label={tr("audiobook.phone.contents", "目录")}
            className="grid max-w-67.5 flex-1 grid-cols-2 gap-0.75 rounded-xl bg-muted p-0.75"
          >
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                data-audiobook-sheet-tab={tab}
                aria-selected={props.tab === tab}
                className={cn(
                  "h-9.5 cursor-pointer rounded-[9px] border-0 bg-transparent text-[15px] text-muted-foreground transition-[background-color,color,box-shadow] duration-fast ease-standard motion-reduce:transition-none",
                  props.tab === tab && "bg-card font-semibold text-foreground shadow-raised",
                )}
                onClick={() => props.onTabChange(tab)}
              >
                {tabLabel(tab)}
              </button>
            ))}
          </div>
          <DialogClose asChild>
            <Button variant="ghost" className="text-[15px] font-semibold text-accent-line">
              {tr("audiobook.phone.done", "完成")}
            </Button>
          </DialogClose>
        </div>

        <div
          key={props.tab}
          role="tabpanel"
          className="animate-page-fade min-h-0 flex-1 overflow-y-auto overscroll-contain pb-safe-3"
        >
          {props.tab === "acts" ? (
            <ol className="flex flex-col gap-1 p-2" data-audiobook="phone-act-list">
              {props.lecture.acts.map((act, index) => (
                <li key={act.id}>
                  <ActRow
                    act={act}
                    active={index === props.activeActIndex}
                    playing={props.playing}
                    onPick={() => {
                      props.onSeekAct(index);
                      close();
                    }}
                  />
                </li>
              ))}
            </ol>
          ) : (
            <BlackboardPane
              act={activeAct}
              activeCardId={props.activeCardId}
              activeChainStepId={props.activeChainStepId}
              playing={props.playing}
              generating={props.generating}
              onJumpPage={(page) => {
                close();
                props.onJumpPage(page);
              }}
              className="rounded-none border-0 bg-transparent"
            />
          )}
        </div>
      </DialogSheetContent>
    </Dialog>
  );
}

function ActRow(props: { act: AudiobookAct; active: boolean; playing: boolean; onPick: () => void }) {
  const tr = useAudiobookText();
  const { act, active } = props;
  const ready = act.status === "ready" && act.sentences.length > 0;
  const status = active
    ? tr("audiobook.phone.nowPlaying", "正在讲")
    : act.status === "generating"
      ? tr("audiobook.phone.actPreparing", "备课中")
      : act.status === "error"
        ? tr("audiobook.phone.actFailed", "生成失败")
        : act.status === "pending"
          ? tr("audiobook.phone.actQueued", "待生成")
          : tr("audiobook.phone.minutes", `${act.durationMinutes} 分钟`, { n: act.durationMinutes });

  return (
    <button
      type="button"
      disabled={!ready}
      onClick={props.onPick}
      data-audiobook-act={act.index}
      data-act-status={act.status}
      aria-current={active ? "step" : undefined}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-fast ease-standard",
        active ? "bg-secondary-faint" : "can-hover:hover:bg-muted-faint",
        ready ? "cursor-pointer active:bg-muted-soft" : "cursor-default opacity-60",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-meta font-semibold",
          active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        {act.index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-body", active ? "font-semibold text-foreground" : "text-foreground")}>
          {act.title}
        </span>
        {act.subtitle && <span className="block truncate text-caption text-muted-foreground">{act.subtitle}</span>}
      </span>
      <span
        className={cn(
          "flex shrink-0 items-center gap-1.5 text-meta",
          active ? "font-medium text-accent-line" : "text-faint-foreground",
        )}
      >
        {(act.status === "generating" || (active && props.playing)) && (
          <span
            aria-hidden
            className="inline-block h-1.5 w-1.5 rounded-full bg-accent-line animate-pulse motion-reduce:animate-none"
          />
        )}
        {act.status === "error" && !active && (
          <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-destructive" />
        )}
        {status}
      </span>
    </button>
  );
}
