// The reader's top bar, floating over the page as frosted capsules
// (base/chrome.ts): navigation on the left, the annotation rack in the middle,
// the Update pill, then one capsule with the call controls, AI entry and
// "More" on the right. The page
// number is not here: it is the footer line of the reader's left panel (Sidebar).
// While a conversation fills the page under it, the bar keeps the close key
// (or the way back to its lesson for an aside) on the left, the highlight and
// AI pens in the tool capsule so replies stay markable, and the call controls
// on the right, without the sidebar toggle, book-level entry or "More".
// The bar owns the overflow menu's contents; every other control reports up to
// App.

import { cn } from "../lib/utils";
import { useMemo, type ReactNode, type Ref, type RefObject } from "react";
import type { ViewInstance, ViewStats } from "../../../platform/app/reader-contract";
import type { LevelGate } from "../../../reading/turn/call-state";
import { useT } from "../../../i18n";
import type { ToolType } from "./types";
import { IconHeadphones } from "../audiobook/icons";
import {
  IconBookSparkle,
  IconChevronLeft,
  IconClose,
  IconFitWidth,
  IconGear,
  IconPagedLayout,
  IconSidebar,
  IconZoomIn,
  IconZoomOut,
} from "../base/icons";
import MoreMenu, { type MoreItem } from "./MoreMenu";
import { zoomResetLabel } from "./reader-zoom-keys";
import PenToolbar from "./PenToolbar";
import { hasTouchInput, rackOmits } from "./reader-tool";
import { Button } from "../ui/button";
import { BackButton } from "../common/BackButton";
import { toggleReaderPanel } from "./reader-panel-transition";
import { shellOriginLabelKey } from "../base/shell-origin";
import { BAR_CONTROL, BAR_CONTROL_ON, BAR_GROUP, BAR_ICON } from "../base/chrome";
import type { BookPrepStatus } from "../../../reading/session/book-prep";

// The conversation on the page under the bar (App's chat-main view).
export interface ReaderBarConversation {
  // An aside's way back to its lesson.
  back?: { label: string; detail?: string | null; onClick: () => void };
  // Close a conversation back to the book without leaving a corner card.
  onClose?: () => void;
}

export default function ReaderTopBar(props: {
  view: RefObject<ViewInstance | null>;
  stats: ViewStats | null;
  viewReady: boolean;
  sidebarOpen: boolean;
  // Prep/notes generating while the drawer is shut: the toggle carries a dot.
  sidebarBusy: boolean;
  onToggleSidebar: () => void;
  onCloseReader: () => void;
  status: string;
  tool: { type: ToolType; color: string };
  onToolChange: (tool: { type: ToolType; color: string }) => void;
  onOpenAudiobook?: () => void;
  audiobookOpen?: boolean;
  onOpenBookThread: () => void;
  prepStatus?: BookPrepStatus;
  // Which of the two controls that open a level are dim right now, and why
  // (reading/call-state.ts). Null on a field means that one is live.
  gate: LevelGate;
  onOpenSettings: () => void;
  // Something in Settings needs attention (today: sync is not running).
  settingsAlert: boolean;
  // The corner companion is out: the bar's left half leaves it room.
  companionShown: boolean;
  // Lumen owns the voice session and mounts its controls here over the book.
  callControlsRef?: Ref<HTMLDivElement>;
  conversation?: ReaderBarConversation | null;
  // The desktop's Update pill (common/UpdateEntry.tsx), first on the right.
  update?: ReactNode;
}) {
  const t = useT();
  const { view, stats, sidebarOpen, gate, conversation } = props;
  // Read once: the pointers a device has do not change under a reading session.
  const omit = useMemo(
    () => rackOmits(hasTouchInput(typeof window === "undefined" ? undefined : window)),
    [],
  );
  // Conversations keep highlight and AI pens on replies while omitting navlock,
  // which only applies to turning pages in a book.
  const toolOmit = useMemo<readonly ToolType[]>(
    () => (conversation ? (omit.includes("navlock") ? omit : [...omit, "navlock"]) : omit),
    [conversation, omit],
  );
  const BOOK_THREAD = t("reader.top.learnBook");
  const prepStatus = props.prepStatus ?? "ready";
  const prepReady = prepStatus === "ready";
  const prepPreparing = prepStatus === "extracting" || prepStatus === "running";
  const prepClass = prepReady
    ? "text-accent-line"
    : prepPreparing
      ? "opacity-60"
      : "opacity-45 can-hover:hover:opacity-75";
  const prepHint = prepReady
    ? null
    : t(prepPreparing ? "shell.bookPrep.buttonPreparing" : "shell.bookPrep.buttonNotReady");

  const paged = stats?.layout === "paged";

  // The "More" overflow: low-frequency view controls collapsed out of the main
  // bar (zoom, fit, the paged-flip opt-in).
  const moreItems: MoreItem[] = [
    {
      kind: "action",
      label: zoomResetLabel(stats?.layout, t),
      icon: IconFitWidth,
      disabled: !stats?.canZoomReset,
      onClick: () => view.current?.zoomReset(),
    },
    {
      kind: "action",
      label: t("reader.top.zoomIn"),
      icon: IconZoomIn,
      disabled: !stats?.canZoomIn,
      onClick: () => view.current?.zoomIn(),
    },
    {
      kind: "action",
      label: t("reader.top.zoomOut"),
      icon: IconZoomOut,
      disabled: !stats?.canZoomOut,
      onClick: () => view.current?.zoomOut(),
    },
    { kind: "divider" },
    {
      kind: "toggle",
      label: t("reader.top.pagedFlip"),
      icon: IconPagedLayout,
      on: paged,
      disabled: !props.viewReady,
      onClick: () => view.current?.setLayout(paged ? "vertical" : "paged"),
    },
    { kind: "divider" },
    {
      kind: "action",
      label: t("reader.top.settings"),
      icon: IconGear,
      onClick: props.onOpenSettings,
    },
  ];

  return (
    <>
      <div className={cn("flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2", props.companionShown && "max-w-[calc(50%-3.25rem)]")}>
        {/* LEFT: navigation, one capsule */}
        <div data-chrome-flip="" className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className={BAR_GROUP}>
            {!conversation && (
              <Button
                variant="ghost"
                size="icon"
                className={cn(BAR_CONTROL, sidebarOpen && BAR_CONTROL_ON)}
                title={sidebarOpen ? t("reader.top.closePanel") : t("reader.top.openPanel")}
                aria-label={sidebarOpen ? t("reader.top.closePanel") : t("reader.top.openPanel")}
                aria-pressed={sidebarOpen}
                onClick={() => toggleReaderPanel(props.onToggleSidebar, undefined, { scales: stats?.layout !== "paged" })}
              >
                {/* Background-work dot: prep/notes generating while the drawer is
                    shut (docs: iPad adaptation). Pinned to the glyph, not the
                    hit area, which on a touch screen is the bar's full height. */}
                <span className="relative flex">
                  <IconSidebar size={BAR_ICON} />
                  {props.sidebarBusy && (
                    <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-accent-line ring-2 ring-background" />
                  )}
                </span>
              </Button>
            )}
            {conversation ? (
              conversation.back ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(BAR_CONTROL, "w-auto gap-1 pr-3 pl-1.5 text-[13px] coarse:w-auto coarse:min-w-11")}
                  title={conversation.back.label}
                  aria-label={conversation.back.label}
                  onClick={conversation.back.onClick}
                >
                  <IconChevronLeft size={BAR_ICON} />
                  <span>{conversation.back.label}</span>
                  {conversation.back.detail && (
                    <span className="text-faint-foreground [font-variant-numeric:tabular-nums]">{conversation.back.detail}</span>
                  )}
                </Button>
              ) : conversation.onClose ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className={BAR_CONTROL}
                  title={t("chat.call.close")}
                  aria-label={t("chat.call.close")}
                  onClick={conversation.onClose}
                >
                  <IconClose size={BAR_ICON} />
                </Button>
              ) : null
            ) : (
              // The way out, named for the screen the book was opened from
              // (base/shell-origin.ts); the chevron alone on a phone, where
              // every pixel of center width counts.
              <BackButton
                to={t(shellOriginLabelKey())}
                onBack={props.onCloseReader}
                compact
                className={BAR_CONTROL}
              />
            )}
          </div>
          {/* No title breadcrumb: the book is open in front of the reader, so
              its name carries no information and the width is better spent on
              the tool group (tight on a phone). */}
          {!conversation && props.status && (
            <span className="flex-none text-caption text-status-warning">{props.status}</span>
          )}
        </div>

        {/* CENTER: the tool capsule. Leave the middle clear for Lumen; the
            tools can scroll on narrow bars. */}
        <div className={cn("relative flex min-w-0 flex-1 items-center justify-start overflow-x-auto", !props.companionShown && "sm:justify-center")}>
          <div data-chrome-flip="" className={BAR_GROUP}>
            <PenToolbar
              orientation="horizontal"
              tool={props.tool}
              onToolChange={props.onToolChange}
              disabled={gate.aiPen === null ? undefined : { ai: gate.aiPen }}
              omit={toolOmit}
            />
          </div>
        </div>
      </div>

      <div data-chrome-flip="" className="relative ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
        {props.update && <div className={cn(BAR_GROUP, "empty:hidden")}>{props.update}</div>}
        {/* RIGHT: one capsule. Lumen's call controls first (portalled in from
            companion/LumenTop.tsx, drawn as this capsule's controls), then the
            audiobook, AI entry and More; a conversation keeps only the call controls. */}
        <div className={cn(BAR_GROUP, "[&:not(:has(button))]:hidden")}>
          {props.callControlsRef && (
            <div ref={props.callControlsRef} className="flex empty:hidden [body:has([data-slot=dialog-full-screen-content][data-state=open])_&]:invisible" />
          )}
          {!conversation && (
            <>
              {props.onOpenAudiobook && (
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(
                    BAR_CONTROL,
                    "relative w-auto gap-1 px-2.5 text-caption font-medium coarse:w-auto",
                    prepClass,
                  )}
                  data-audiobook-trigger="topbar"
                  data-prep-status={prepStatus}
                  title={prepHint ? `${t("reader.audiobook.open")} — ${prepHint}` : t("reader.audiobook.open")}
                  aria-label={t("reader.audiobook.open")}
                  onClick={props.onOpenAudiobook}
                >
                  <IconHeadphones size={BAR_ICON} />
                  <span>{t("reader.audiobook.open")}</span>
                  {prepPreparing && (
                    <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent-line motion-safe:animate-pulse" aria-hidden />
                  )}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className={cn(BAR_CONTROL, "relative", gate.bookThread === null && prepClass)}
                data-lesson-trigger="topbar"
                data-prep-status={prepStatus}
                disabled={gate.bookThread !== null}
                title={
                  gate.bookThread !== null
                    ? gate.bookThread
                    : prepHint
                      ? `${BOOK_THREAD} — ${prepHint}`
                      : BOOK_THREAD
                }
                aria-label={gate.bookThread === null ? BOOK_THREAD : `${BOOK_THREAD}: ${gate.bookThread}`}
                onClick={props.onOpenBookThread}
              >
                <IconBookSparkle size={BAR_ICON} />
                {gate.bookThread === null && prepPreparing && (
                  <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent-line motion-safe:animate-pulse" aria-hidden />
                )}
              </Button>
              <MoreMenu items={moreItems} alert={props.settingsAlert} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
