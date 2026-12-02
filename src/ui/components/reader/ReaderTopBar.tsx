// The reader's top bar: navigation on the left, the annotation rack and page
// indicator in the middle, the AI entry and the "More" overflow on the right.
// The bar owns the overflow menu's contents; every other control reports up to
// App.

import { useMemo, type RefObject } from "react";
import type { ViewInstance, ViewStats } from "../../../platform/app/reader-contract";
import type { LevelGate } from "../../../reading/turn/call-state";
import { useCompanionName } from "../base/use-companion-name";
import { useT } from "../../../i18n";
import type { ToolType } from "./types";
import {
  IconBookSparkle,
  IconFitWidth,
  IconGear,
  IconPagedLayout,
  IconSidebar,
  IconZoomIn,
  IconZoomOut,
} from "../base/icons";
import MoreMenu, { type MoreItem } from "./MoreMenu";
import { readerPageText } from "./reader-page-text";
import { zoomResetLabel } from "./reader-zoom-keys";
import PenToolbar from "./PenToolbar";
import { hasTouchInput, rackOmits } from "./reader-tool";
import { Button } from "../ui/button";
import companionIcon from "../companion/companion-icon.webp";
import { cn } from "../lib/utils";
import { Separator } from "../ui/separator";

// The companion's row in the overflow menu wears the companion's own face: the hand-drawn
// water drop on a transparent ground, strokes thickened so they hold up at
// menu size. Every other row there carries a line glyph.
function IconCompanion({ size = 20 }: { size?: number }) {
  return (
    <img
      src={companionIcon}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
    />
  );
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
  onOpenBookThread: () => void;
  // Which of the two controls that open a level are dim right now, and why
  // (reading/call-state.ts). Null on a field means that one is live.
  gate: LevelGate;
  onOpenSettings: () => void;
  // Something in Settings needs attention (today: sync is not running).
  settingsAlert: boolean;
  // The corner companion's switch (docs/68). In the reader it is a row in the
  // "More" menu, not a control in the bar: it is the one thing here that is not
  // about the open book.
  companionShown: boolean;
  onToggleCompanion: () => void;
  // False while the companion experiment is off: there is no switch for it.
  companionAvailable?: boolean;
}) {
  const t = useT();
  const companionName = useCompanionName();
  const { view, stats, sidebarOpen, gate } = props;
  // Read once: the pointers a device has do not change under a reading session.
  const omit = useMemo(
    () => rackOmits(hasTouchInput(typeof window === "undefined" ? undefined : window)),
    [],
  );
  const BOOK_THREAD = t("reader.top.learnBook");

  const pageText = readerPageText(stats, t);
  const paged = stats?.layout === "paged";

  // The "More" overflow: low-frequency view controls collapsed out of the main
  // bar (zoom, fit, the paged-flip opt-in, the companion's switch).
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
    // Not drawn while the companion experiment is off (platform/experiments).
    ...(props.companionAvailable === false
      ? []
      : [
          {
            // The name alone, not companionToggleTitle's "Hide <name>": the row names the thing
            // and the On/Off on its right says which way it stands.
            kind: "toggle" as const,
            label: t("reader.top.companion", { name: companionName }),
            icon: IconCompanion,
            on: props.companionShown,
            onClick: props.onToggleCompanion,
          },
        ]),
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
      {/* The left lane ends before the widest Lumen group: half the head,
          two call buttons, the box and their gaps. Its rack can scroll in
          smaller windows. With Lumen hidden, the tools use the full bar. */}
      <div className={cn(
        "contents group-has-data-[lumen-bar]/wide:flex group-has-data-[lumen-bar]/wide:min-w-0",
        "group-has-data-[lumen-bar]/wide:flex-1 group-has-data-[lumen-bar]/wide:items-center",
        "group-has-data-[lumen-bar]/wide:gap-1.5 sm:group-has-data-[lumen-bar]/wide:gap-2",
        "sm:group-has-data-[lumen-bar]/wide:max-w-[calc(50dvw-2*var(--lumen-key-size)-4.8125rem-env(safe-area-inset-left))]",
      )}>
        {/* LEFT: navigation */}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="relative flex-none text-muted-foreground"
            title={sidebarOpen ? t("reader.top.closePanel") : t("reader.top.openPanel")}
            aria-label={sidebarOpen ? t("reader.top.closePanel") : t("reader.top.openPanel")}
            aria-pressed={sidebarOpen}
            onClick={props.onToggleSidebar}
          >
            <IconSidebar size={18} />
            {/* Background-work dot: prep/notes generating while the drawer is
                shut (docs: iPad adaptation). */}
            {props.sidebarBusy && (
              <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-line ring-2 ring-background" />
            )}
          </Button>
          {/* In a compact bar, limit the label so every pen has room. */}
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "w-auto flex-none gap-0 px-1 text-[13px] text-muted-foreground coarse:w-auto coarse:min-w-[44px] sm:px-2",
              "sm:max-lg:group-has-data-[lumen-bar]/wide:max-w-13",
            )}
            title={t("reader.top.backToLibrary")}
            aria-label={t("reader.top.backToLibrary")}
            onClick={props.onCloseReader}
          >
            <span aria-hidden className="sm:hidden">‹</span>
            <span className="hidden min-w-0 truncate sm:inline">‹ {t("reader.top.library")}</span>
          </Button>
          {props.status && (
            <span className="ml-1 flex-none text-xs text-[#b45309] sm:ml-3">{props.status}</span>
          )}
        </div>

        {/* The compact page label sits beyond Lumen's name, next to the AI entry.
            Its containing block is the header, outside the rack's scroll band. */}
        <div className={cn(
          "flex min-w-0 flex-1 items-center justify-start gap-1.5 overflow-x-auto sm:justify-center sm:gap-2",
          "sm:group-has-data-[lumen-bar]/wide:justify-start",
          "sm:max-lg:group-has-data-[lumen-bar]/wide:[&>[role=toolbar]]:p-0",
        )}>
          <PenToolbar
            orientation="horizontal"
            tool={props.tool}
            onToolChange={props.onToolChange}
            disabled={gate.aiPen === null ? undefined : { ai: gate.aiPen }}
            omit={omit}
          />
          <Separator orientation="vertical" className="flex-none data-[orientation=vertical]:h-5 sm:max-lg:group-has-data-[lumen-bar]/wide:hidden" />
          <span
            className={cn(
              "flex-none whitespace-nowrap px-0.5 text-[13px] text-muted-foreground tabular-nums",
              "sm:max-lg:group-has-data-[lumen-bar]/wide:absolute",
              "sm:max-lg:group-has-data-[lumen-bar]/wide:right-[calc(var(--reader-actions-width)+0.5rem)]",
              "sm:max-lg:group-has-data-[lumen-bar]/wide:max-w-24 sm:max-lg:group-has-data-[lumen-bar]/wide:truncate",
              "max-[700px]:group-has-data-[lumen-bar]/wide:max-w-20",
            )}
            title={pageText.printed ? `${pageText.blocks} · ${pageText.printed}` : pageText.blocks}
          >
            {pageText.blocks}
            {pageText.printed && (
              <span className="ml-1.5 text-faint-foreground">{pageText.printed}</span>
            )}
          </span>
        </div>
      </div>

      {/* RIGHT: AI entry + overflow */}
      <div className="ml-auto flex shrink-0 items-center justify-end gap-0.5 sm:gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="flex-none text-muted-foreground"
          disabled={gate.bookThread !== null}
          title={gate.bookThread ?? BOOK_THREAD}
          aria-label={gate.bookThread === null ? BOOK_THREAD : `${BOOK_THREAD}: ${gate.bookThread}`}
          onClick={props.onOpenBookThread}
        >
          <IconBookSparkle size={20} />
        </Button>
        <MoreMenu items={moreItems} alert={props.settingsAlert} />
        {/* Keep both actions at their usual idle positions through a call,
            with the conversation's expand key at the end. */}
        <span aria-hidden className="hidden w-[calc(var(--lumen-key-size)+0.5rem)] flex-none group-has-data-[lumen-bar]/wide:block" />
      </div>
    </>
  );
}
