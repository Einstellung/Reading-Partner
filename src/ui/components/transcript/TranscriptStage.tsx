import { useEffect, useMemo, type ReactNode } from "react";
import {
  buildTranscriptBlocks,
  inkGlyphOpacity,
  type TranscriptEntry,
  type TranscriptExchange,
  type TranscriptPresentationMode,
} from "../../../radio-station/transcript";
import type { PlayheadSnapshot } from "../../../voice/long-speech";
import type { PlaybackRate } from "../../../voice/playback";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { useInkFrontier, useTranscriptFollow } from "./hooks";

export interface TranscriptStageProps {
  title?: string;
  subtitle?: string;
  entries: readonly TranscriptEntry[];
  activeIndex: number;
  mode?: TranscriptPresentationMode;
  playing?: boolean;
  rate?: number;
  playhead?: PlayheadSnapshot | null;
  holdPreview?: boolean;
  emptyText?: string;
  jumpToLiveLabel?: string;
  estimateDurationMs?: (text: string, rate: PlaybackRate) => number;
  onSeek?: (index: number, entry: TranscriptEntry) => void;
  onToggleStar?: (entry: TranscriptEntry) => void;
  renderActiveFooter?: (entry: TranscriptEntry) => ReactNode;
  headerRight?: ReactNode;
  footerSlot?: ReactNode;
  className?: string;
}

function renderExchange(exchange: TranscriptExchange) {
  return (
    <div
      key={exchange.id}
      data-transcript-exchange={exchange.id}
      className="my-3 flex flex-col gap-2 border-l-2 border-border-subtle pl-3"
    >
      {exchange.label && (
        <span className="text-meta font-medium text-muted-foreground">
          {exchange.label}
        </span>
      )}
      {exchange.turns.map((turn, idx) => (
        <div
          key={`${exchange.id}:${idx}`}
          className={cn(
            "text-ui leading-relaxed",
            turn.speaker.role === "user" ? "text-foreground font-medium" : "text-muted-foreground",
          )}
        >
          <span className="mr-1.5 text-caption text-accent-line">{turn.speaker.label}:</span>
          <span>{turn.text}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Reusable audio-locked transcript display surface for Audiobook, Narrator read-aloud,
 * and future call-in radio shows.
 */
export function TranscriptStage({
  title,
  subtitle,
  entries,
  activeIndex,
  mode = "progressive",
  playing = false,
  rate = 1,
  playhead,
  holdPreview = false,
  emptyText = "暂无内容",
  jumpToLiveLabel = "回到正在讲",
  estimateDurationMs,
  onSeek,
  onToggleStar,
  renderActiveFooter,
  headerRight,
  footerSlot,
  className,
}: TranscriptStageProps) {
  const activeEntry =
    activeIndex >= 0 && activeIndex < entries.length ? entries[activeIndex] : undefined;
  const activeId = activeEntry?.id ?? "";
  const activeText = activeEntry?.text ?? "";
  const activeChars = useMemo(() => Array.from(activeText), [activeText]);

  const inkFrontier = useInkFrontier({
    sentenceKey: activeId,
    segmentId: activeId,
    text: activeText,
    charCount: activeChars.length,
    playing,
    rate,
    pausedByOverlay: holdPreview,
    playhead,
    estimateDurationMs,
  });

  const {
    scrollRef,
    anchorRef,
    detached,
    onContainerScroll,
    onUserInteract,
    scrollToAnchor,
    jumpToLive,
  } = useTranscriptFollow();

  useEffect(() => {
    scrollToAnchor(false);
  }, [activeIndex, activeId, holdPreview, scrollToAnchor]);

  const blocks = useMemo(
    () =>
      buildTranscriptBlocks(entries, {
        activeIndex,
        mode,
        holdPreview,
      }),
    [entries, activeIndex, mode, holdPreview],
  );

  return (
    <section
      data-transcript="stage"
      data-transcript-mode={mode}
      data-transcript-detached={detached ? "true" : "false"}
      className={cn(
        "relative flex h-full min-h-0 flex-col rounded-2xl border border-border-soft bg-card",
        className,
      )}
    >
      {(title || subtitle || entries.length > 0 || headerRight) && (
        <div className="flex shrink-0 items-center justify-between border-b border-border-faint px-5 py-3.5">
          <div className="min-w-0">
            {title && (
              <h2 className="truncate text-headline font-semibold text-foreground">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 truncate text-caption text-muted-foreground">
                {subtitle}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            {entries.length > 0 && (
              <span className="text-meta text-faint-foreground">
                {Math.min(Math.max(activeIndex, 0) + 1, entries.length)} / {entries.length}
              </span>
            )}
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={onContainerScroll}
        onWheel={onUserInteract}
        onTouchMove={onUserInteract}
        data-transcript="scroll"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5"
      >
        {entries.length === 0 ? (
          <div className="py-10 text-center text-ui text-muted-foreground">
            {emptyText}
          </div>
        ) : (
          blocks.map((block) => {
            if (block.kind === "prose") {
              const first = block.items[0]!;
              const last = block.items[block.items.length - 1]!;
              return (
                <div key={block.key} className="space-y-2 pl-4">
                  {first.speaker && (
                    <div className="text-meta font-medium text-muted-foreground">
                      {first.speaker.label}
                    </div>
                  )}
                  <p className="text-body leading-loose text-foreground">
                    {block.items.map((entry) => (
                      <span
                        key={entry.id}
                        data-transcript-entry={entry.id}
                        data-transcript-index={entry.index}
                        className="group/sent inline"
                      >
                        <span
                          role={onSeek ? "button" : undefined}
                          tabIndex={onSeek ? 0 : undefined}
                          onClick={onSeek ? () => onSeek(entry.index, entry) : undefined}
                          onKeyDown={
                            onSeek
                              ? (e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    onSeek(entry.index, entry);
                                  }
                                }
                              : undefined
                          }
                          data-transcript-seek={entry.id}
                          className={cn(
                            "rounded px-0.5 transition-colors",
                            onSeek && "cursor-pointer can-hover:hover:bg-muted-faint",
                          )}
                        >
                          {entry.text}
                        </span>
                        {onToggleStar && (
                          <button
                            type="button"
                            onClick={() => onToggleStar(entry)}
                            aria-label={entry.starred ? "取消收藏该句" : "收藏该句"}
                            aria-pressed={Boolean(entry.starred)}
                            data-transcript-star={entry.id}
                            className={cn(
                              "ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-meta transition-opacity",
                              entry.starred
                                ? "text-accent-line opacity-100"
                                : "text-muted-foreground opacity-0 group-hover/sent:opacity-80 focus:opacity-100",
                            )}
                          >
                            {entry.starred ? "★" : "☆"}
                          </button>
                        )}
                        {" "}
                      </span>
                    ))}
                  </p>
                  {last.exchanges?.map(renderExchange)}
                </div>
              );
            }

            if (block.kind === "active") {
              const entry = block.item;
              const atRest = !playing && inkFrontier <= 0.01;
              return (
                <div
                  key={block.key}
                  ref={anchorRef}
                  data-transcript-entry={entry.id}
                  data-transcript-index={entry.index}
                  aria-current="step"
                  className="space-y-3"
                >
                  {entry.speaker && (
                    <div className="pl-4 text-meta font-medium text-accent-line">
                      {entry.speaker.label}
                    </div>
                  )}
                  <p className="group/sent relative pl-4 text-body leading-loose text-foreground">
                    <span
                      aria-hidden="true"
                      data-reading-cursor="true"
                      data-reading-style="ink-bloom"
                      className={cn(
                        "absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent-line transition-opacity duration-base",
                        playing && !holdPreview ? "animate-pulse opacity-90" : "opacity-40",
                      )}
                    />
                    <span
                      role={onSeek ? "button" : undefined}
                      tabIndex={onSeek ? 0 : undefined}
                      onClick={onSeek ? () => onSeek(entry.index, entry) : undefined}
                      onKeyDown={
                        onSeek
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onSeek(entry.index, entry);
                              }
                            }
                          : undefined
                      }
                      data-transcript-seek={entry.id}
                      className={onSeek ? "cursor-pointer" : undefined}
                    >
                      {activeChars.map((ch, idx) => (
                        <span
                          key={idx}
                          style={{
                            opacity: inkGlyphOpacity(inkFrontier, idx, atRest),
                          }}
                        >
                          {ch}
                        </span>
                      ))}
                    </span>
                    {onToggleStar && (
                      <button
                        type="button"
                        onClick={() => onToggleStar(entry)}
                        aria-label={entry.starred ? "取消收藏该句" : "收藏该句"}
                        aria-pressed={Boolean(entry.starred)}
                        data-transcript-star={entry.id}
                        className={cn(
                          "ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-meta transition-opacity",
                          entry.starred
                            ? "text-accent-line opacity-100"
                            : "text-muted-foreground opacity-0 group-hover/sent:opacity-80 focus:opacity-100",
                        )}
                      >
                        {entry.starred ? "★" : "☆"}
                      </button>
                    )}
                  </p>
                  {entry.exchanges?.map(renderExchange)}
                  {renderActiveFooter?.(entry)}
                </div>
              );
            }

            const entry = block.item;
            return (
              <p
                key={block.key}
                data-transcript-entry={entry.id}
                data-transcript-index={entry.index}
                data-transcript-preview="true"
                className="pl-4 text-body leading-loose text-foreground opacity-25 transition-opacity duration-base can-hover:hover:opacity-65"
              >
                <span
                  role={onSeek ? "button" : undefined}
                  tabIndex={onSeek ? 0 : undefined}
                  onClick={onSeek ? () => onSeek(entry.index, entry) : undefined}
                  onKeyDown={
                    onSeek
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSeek(entry.index, entry);
                          }
                        }
                      : undefined
                  }
                  data-transcript-seek={entry.id}
                  className={onSeek ? "cursor-pointer" : undefined}
                >
                  {entry.text}
                </span>
              </p>
            );
          })
        )}
      </div>

      {detached && (
        <div className="pointer-events-none absolute right-5 bottom-4 z-10 flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={jumpToLive}
            data-transcript-action="jump-to-live"
            className="pointer-events-auto rounded-full border-border bg-popover px-3 text-caption font-medium text-foreground shadow-overlay"
          >
            {jumpToLiveLabel}
          </Button>
        </div>
      )}

      {footerSlot}
    </section>
  );
}
