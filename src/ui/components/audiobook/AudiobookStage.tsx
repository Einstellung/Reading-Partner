import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { OVERLAY_MOTION, OVERLAY_Z, OverlayLayer } from "../ui/overlay";
import { ActRail } from "./ActRail";
import { AudiobookMiniPill } from "./AudiobookMiniPill";
import { BlackboardPane } from "./BlackboardPane";
import { useAudiobookText } from "./i18n";
import { isLectureTap } from "./lecture-tap";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconHeadphones,
  IconMic,
  IconMicOff,
  IconPause,
  IconPlay,
  IconShrink,
} from "./icons";
import { TeleprompterPane } from "./TeleprompterPane";
import type { AudiobookStageProps } from "./types";

const RATES = [1, 1.2, 1.5] as const;

export function AudiobookStage({
  lecture,
  bookTitle,
  open,
  minimized,
  playing,
  rate,
  playhead,
  micActive,
  qaOpen,
  qaTurns,
  qaBusy,
  qaSpeaking,
  generating,
  error,
  voiceTranscript,
  voiceFeedback,
  companionSlot,
  onClose,
  onRetry,
  onMinimize,
  onExpand,
  onPlayPause,
  onSeekSentence,
  onSeekAct,
  onRateChange,
  onToggleStar,
  onJumpPage,
  onOpenQa,
  onSubmitQa,
  onResumeFromQa,
  onToggleMic,
  onVoiceUtterance,
}: AudiobookStageProps) {
  const tr = useAudiobookText();
  const demoVoiceChips = import.meta.env?.VITE_DEMO === "1" && Boolean(onVoiceUtterance);

  if (!open) return null;

  if (!lecture) {
    if (minimized) return null;
    const title = bookTitle?.trim() || tr("audiobook.stageLabel", "Lumen 讲书厅");
    const showError = Boolean(error) && !generating;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tr("audiobook.stageAria", `Lumen 讲书厅：${title}`, { title })}
        data-audiobook="stage"
        className={cn(
          "fixed inset-0 flex flex-col bg-background text-foreground",
          OVERLAY_Z.page,
          OVERLAY_MOTION.page,
        )}
      >
        <OverlayLayer />

        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-card pt-safe-4 pr-safe-6 pb-3 pl-safe-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-accent-line">
              <IconHeadphones size={18} />
            </span>
            <div className="min-w-0">
              <span className="text-meta font-semibold uppercase tracking-wide text-accent-line">
                {tr("audiobook.stageLabel", "Lumen 讲书厅")}
              </span>
              <h1 className="truncate text-headline font-semibold text-foreground">
                {title}
              </h1>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            data-audiobook-action="close"
            aria-label={tr("audiobook.close", "关闭讲书厅")}
          >
            <IconClose size={16} />
          </Button>
        </header>

        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          {showError ? (
            <div data-audiobook="stage-error" className="flex flex-col items-center gap-4">
              <p className="text-body font-medium text-foreground">
                {tr("audiobook.loadErrorTitle", "讲书准备未能完成")}
              </p>
              <p className="text-ui text-muted-foreground">{error}</p>
              <div className="flex items-center gap-2">
                {onRetry && (
                  <Button
                    type="button"
                    variant="default"
                    size="capsule"
                    onClick={onRetry}
                    data-audiobook-action="retry"
                  >
                    {tr("audiobook.retry", "重试备课")}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="capsule"
                  onClick={onClose}
                  data-audiobook-action="close-error"
                >
                  {tr("audiobook.close", "关闭")}
                </Button>
              </div>
            </div>
          ) : (
            <div data-audiobook="stage-loading" className="flex flex-col items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-accent-line animate-pulse">
                <IconHeadphones size={22} />
              </span>
              <p className="text-body font-medium text-foreground">
                {tr("audiobook.generating", "正在梳理全书脉络并准备第一幕…")}
              </p>
            </div>
          )}
        </main>
      </div>
    );
  }

  if (minimized) {
    return (
      <AudiobookMiniPill
        lecture={lecture}
        visible
        playing={playing}
        onPlayPause={onPlayPause}
        onExpand={onExpand}
        onClose={onClose}
      />
    );
  }

  const activeActIndex = Math.min(
    Math.max(0, lecture.cursor.actIndex),
    Math.max(0, lecture.acts.length - 1),
  );
  const activeAct = lecture.acts[activeActIndex] ?? null;
  const activeSentenceIndex = Math.min(
    Math.max(0, lecture.cursor.sentenceIndex),
    Math.max(0, (activeAct?.sentences.length ?? 1) - 1),
  );
  const activeSentence = activeAct?.sentences[activeSentenceIndex];

  const prevAct = activeActIndex > 0 ? lecture.acts[activeActIndex - 1] : null;
  const nextAct =
    activeActIndex + 1 < lecture.acts.length
      ? lecture.acts[activeActIndex + 1]
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(
        "audiobook.stageAria",
        `Lumen 讲书厅：${lecture.bookTitle}`,
        { title: lecture.bookTitle },
      )}
      data-audiobook="stage"
      className={cn(
        "fixed inset-0 flex flex-col bg-background text-foreground",
        OVERLAY_Z.page,
        OVERLAY_MOTION.page,
      )}
    >
      <OverlayLayer />

      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-card pt-safe-4 pr-safe-6 pb-3 pl-safe-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-accent-line">
            <IconHeadphones size={18} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-meta font-semibold uppercase tracking-wide text-accent-line">
                {tr("audiobook.stageLabel", "Lumen 讲书厅")}
              </span>
              <span className="text-meta text-faint-foreground">
                · {lecture.totalMinutes}{" "}
                {tr("audiobook.minutesUnit", "分钟")}
              </span>
              {generating && (
                <span className="rounded-full bg-muted-soft px-2 py-0.5 text-meta font-medium text-accent-line animate-pulse">
                  {tr("audiobook.generatingBadge", "正在生成后续幕")}
                </span>
              )}
            </div>
            <h1 className="truncate text-headline font-semibold text-foreground">
              {lecture.bookTitle}
            </h1>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onMinimize}
            data-audiobook-action="minimize"
            aria-label={tr("audiobook.minimize", "收起为浮窗")}
            className="gap-1.5 rounded-full"
          >
            <IconShrink size={14} />
            <span className="hidden sm:inline">
              {tr("audiobook.minimizeShort", "收起")}
            </span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            data-audiobook-action="close"
            aria-label={tr("audiobook.close", "关闭讲书厅")}
          >
            <IconClose size={16} />
          </Button>
        </div>
      </header>

      <ActRail
        acts={lecture.acts}
        activeActIndex={activeActIndex}
        onSeekAct={onSeekAct}
        className="pr-safe-6 pl-safe-6"
      />

      <main
        className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 gap-4 overflow-hidden pt-4 pr-safe-4 pb-4 pl-safe-4 md:grid-cols-12"
        data-audiobook="lecture"
        // A press anywhere on the lecture while a question is open closes it,
        // and the lecture goes on from where it stopped.
        onClick={(event) => {
          if (qaOpen && isLectureTap(event.target)) onResumeFromQa();
        }}
      >
        <div
          className={cn(
            "min-h-0 overflow-y-auto md:col-span-5",
            qaOpen ? "max-h-64 md:max-h-none" : "max-h-none",
          )}
        >
          <BlackboardPane
            act={activeAct}
            activeCardId={activeSentence?.cardId}
            activeChainStepId={activeSentence?.chainStepId}
            playing={playing}
            generating={generating}
            companionSlot={companionSlot}
            onJumpPage={onJumpPage}
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:col-span-7">
          <TeleprompterPane
            act={activeAct}
            actIndex={activeActIndex}
            activeSentenceIndex={activeSentenceIndex}
            pinnedQas={lecture.pinnedQas}
            playing={playing}
            rate={rate}
            playhead={playhead}
            qaOpen={qaOpen}
            qaTurns={qaTurns}
            qaBusy={qaBusy}
            qaSpeaking={qaSpeaking}
            micActive={micActive}
            voiceTranscript={voiceTranscript}
            onSeekSentence={onSeekSentence}
            onToggleStar={onToggleStar}
            onJumpPage={onJumpPage}
            onSubmitQa={onSubmitQa}
            onToggleMic={onToggleMic}
            onVoiceUtterance={onVoiceUtterance}
            seekable={!qaOpen}
          />
        </div>
      </main>

      <footer className="shrink-0 border-t border-border-subtle bg-card pt-3 pr-safe-6 pb-safe-4 pl-safe-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!prevAct || prevAct.status !== "ready"}
              onClick={() => onSeekAct(activeActIndex - 1)}
              data-audiobook-action="prev-act"
              className="gap-1 rounded-full"
            >
              <IconChevronLeft size={15} />
              <span>{tr("audiobook.prevAct", "上一幕")}</span>
            </Button>

            <Button
              type="button"
              variant="default"
              size="capsule"
              onClick={onPlayPause}
              data-audiobook-action="play-pause"
              className="gap-2"
            >
              {playing ? <IconPause size={15} /> : <IconPlay size={15} />}
              <span>
                {playing
                  ? tr("audiobook.pauseShort", "暂停")
                  : tr("audiobook.playShort", "播放")}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!nextAct || nextAct.status !== "ready"}
              onClick={() => onSeekAct(activeActIndex + 1)}
              data-audiobook-action="next-act"
              className="gap-1 rounded-full"
            >
              <span>{tr("audiobook.nextAct", "下一幕")}</span>
              <IconChevronRight size={15} />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={tr("audiobook.playbackRate", "播放倍速")}
              className="flex items-center gap-1 rounded-full border border-border-soft bg-muted-faint p-1"
            >
              {RATES.map((r) => {
                const selected = Math.abs(rate - r) < 0.01;
                return (
                  <Button
                    key={r}
                    type="button"
                    variant={selected ? "soft-selected" : "ghost"}
                    size="xs"
                    data-audiobook-rate={r}
                    aria-pressed={selected}
                    onClick={() => onRateChange(r)}
                    className="rounded-full px-2.5 py-1 text-caption font-medium"
                  >
                    {r.toFixed(1)}x
                  </Button>
                );
              })}
            </div>

            {!qaOpen && (
              <div
                data-audiobook="voice-hint-bar"
                className="flex flex-wrap items-center gap-1.5 rounded-full border border-border-soft bg-muted-faint py-1 pr-1.5 pl-2"
              >
                {onToggleMic && (
                  <button
                    type="button"
                    data-audiobook-action="toggle-mic"
                    aria-pressed={micActive}
                    aria-label={
                      micActive
                        ? tr("audiobook.micOff", "静音随时插话")
                        : tr("audiobook.micOn", "开启随时插话")
                    }
                    onClick={onToggleMic}
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors",
                      micActive
                        ? "bg-secondary text-accent-line"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {micActive ? <IconMic size={14} /> : <IconMicOff size={14} />}
                  </button>
                )}

                <span
                  data-audiobook="voice-status"
                  className={cn(
                    "max-w-xs truncate px-1.5 text-caption",
                    voiceTranscript || voiceFeedback
                      ? "font-medium text-accent-line"
                      : "text-muted-foreground",
                  )}
                >
                  {voiceTranscript
                    ? `正在听：“${voiceTranscript}”`
                    : voiceFeedback
                      ? voiceFeedback
                      : micActive
                        ? tr(
                            "audiobook.voiceHandsFreeHint",
                            "随时直接开口提问 · 说「暂停 / 下一幕」也可控制",
                          )
                        : tr(
                            "audiobook.voiceMutedHint",
                            "语音监听已静音 · 点麦克风即可随时插话",
                          )}
                </span>

                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={onOpenQa}
                  data-audiobook-action="open-qa"
                  className="rounded-full px-2.5 text-caption text-muted-foreground hover:text-foreground"
                >
                  <span>{tr("audiobook.typeToAsk", "打字提问")}</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {demoVoiceChips && !qaOpen && (
          <div
            data-audiobook="voice-demo-strip"
            className="mx-auto mt-2 flex max-w-6xl flex-wrap items-center justify-end gap-2 text-caption text-muted-foreground"
          >
            <span>模拟说话免点击：</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-voice-demo="ask"
              onClick={() =>
                onVoiceUtterance?.("为什么国内储蓄率高会变成对外顺差？")
              }
              className="rounded-full"
            >
              “为什么国内储蓄率高会变成对外顺差？”
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-voice-demo="next-act"
              onClick={() => onVoiceUtterance?.("下一幕")}
              className="rounded-full"
            >
              “下一幕”
            </Button>
          </div>
        )}
      </footer>
    </div>
  );
}
