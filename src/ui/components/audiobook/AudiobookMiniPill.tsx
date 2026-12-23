import type { CSSProperties } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { OVERLAY_SAFE, OVERLAY_Z, OverlayLayer } from "../ui/overlay";
import { useAudiobookText } from "./i18n";
import {
  IconClose,
  IconExpand,
  IconHeadphones,
  IconPause,
  IconPlay,
} from "./icons";
import type { AudiobookLecture } from "./types";

export interface AudiobookMiniPillProps {
  lecture: AudiobookLecture | null;
  visible: boolean;
  playing: boolean;
  onPlayPause: () => void;
  onExpand: () => void;
  onClose?: () => void;
  className?: string;
  /** Where it floats when the screen under it has a bar of its own on the bottom edge. */
  style?: CSSProperties;
}

export function AudiobookMiniPill({
  lecture,
  visible,
  playing,
  onPlayPause,
  onExpand,
  onClose,
  className,
  style,
}: AudiobookMiniPillProps) {
  const tr = useAudiobookText();

  if (!visible || !lecture) return null;

  const activeAct = lecture.acts[lecture.cursor.actIndex] ?? lecture.acts[0];
  const activeSentence =
    activeAct?.sentences[lecture.cursor.sentenceIndex] ??
    activeAct?.sentences[0];

  return (
    <div
      role="region"
      aria-label={tr("audiobook.miniPill", "讲书浮窗播放器")}
      data-audiobook="mini-pill"
      className={cn(
        "fixed left-1/2 flex w-auto max-w-md -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-popover px-3 py-1.5 shadow-overlay",
        OVERLAY_Z.floating,
        OVERLAY_SAFE.bottom,
        className,
      )}
      style={style}
    >
      <OverlayLayer />

      <Button
        type="button"
        variant="default"
        size="icon"
        aria-label={
          playing
            ? tr("audiobook.pause", "暂停讲书")
            : tr("audiobook.play", "继续讲书")
        }
        data-audiobook-action="mini-play-pause"
        onClick={onPlayPause}
        className="rounded-full"
      >
        {playing ? <IconPause size={14} /> : <IconPlay size={14} />}
      </Button>

      <button
        type="button"
        onClick={onExpand}
        data-audiobook-action="mini-expand"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
      >
        <IconHeadphones size={15} className="shrink-0 text-accent-line" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-caption font-semibold text-foreground">
            {activeAct
              ? `${tr("audiobook.actLabel", `第 ${activeAct.index + 1} 幕`, { index: activeAct.index + 1 })} · ${activeAct.title}`
              : lecture.bookTitle}
          </div>
          {activeSentence && (
            <div className="truncate text-meta text-muted-foreground">
              {activeSentence.text}
            </div>
          )}
        </div>
      </button>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={tr("audiobook.expandStage", "展开讲书厅")}
        onClick={onExpand}
      >
        <IconExpand size={15} />
      </Button>

      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr("audiobook.close", "关闭讲书厅")}
          onClick={onClose}
        >
          <IconClose size={15} />
        </Button>
      )}
    </div>
  );
}
