// The lecture on a phone (docs/82's reading screen, applied to the audiobook).
// The screen is the lecture alone: the text being told, full-bleed, and
// nothing over it. A tap on it brings the bars, as a tap in the middle of a
// page does in the reader; another tap or a drag puts them away. The bars hold
// what the iPad keeps on screen: the way back to the book and the end of the
// lecture on top, and the acts and board sheet, the rate, play, the
// microphone and a typed question underneath. The board is in the sheet; when
// narration reaches a card not yet shown a line says so, and a tap on it opens
// the board.
//
// A tap on a sentence does not move the lecture: on a phone it is the tap that
// brings the bars. Moving back to a sentence is a voice request.
//
// Drawn inside the phone reader (PhoneReader.tsx), not portalled, so the
// shell's keyboard handling reaches the question field (KeyboardShell.tsx).
// The tablet and desktop shell draws AudiobookStage instead.

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { AudiobookMiniPill } from "../../audiobook/AudiobookMiniPill";
import { useAudiobookText } from "../../audiobook/i18n";
import { IconHeadphones, IconPause, IconPlay } from "../../audiobook/icons";
import { TeleprompterPane } from "../../audiobook/TeleprompterPane";
import type { AudiobookStageProps } from "../../audiobook/types";
import { BAR_CONTROL, BAR_GROUP_TOUCH, CHROME_SURFACE } from "../../base/chrome";
import {
  IconChevronLeft,
  IconClose,
  IconKeyboard,
  IconMic,
  IconMicOff,
  IconOutline,
  IconSparkle,
} from "../../base/icons";
import { browserPrefStore } from "../../base/pref-store";
import { inertWhen, useArmedWhenShown } from "../../base/presence";
import { SAFE_BOTTOM, SAFE_TOP } from "../../base/safe-frame";
import { useKeyboardRoom } from "../../common/useKeyboardInset";
import { cn } from "../../lib/utils";
import { Button } from "../../ui/button";
import { OverlayLayer } from "../../ui/overlay";
import PhoneAudiobookSheet from "./PhoneAudiobookSheet";
import {
  chromePinned,
  clearBoardHint,
  isChromeTap,
  isDrag,
  nextRate,
  NO_BOARD_HINT,
  observeBoardCard,
  takeAudiobookTapHint,
  type PhoneAudiobookSheetTab,
} from "./phone-audiobook-chrome";

// How long the board line and the first-open line stay up.
const BOARD_HINT_MS = 6000;
const TAP_HINT_MS = 5000;

// Room the lecture keeps clear under the top bar and over the bottom bar, so
// the line being told is never under either.
const TOP_ROOM = `calc(${SAFE_TOP} + 4.75rem)`;
const BOTTOM_ROOM = `calc(${SAFE_BOTTOM} + 6.5rem)`;
const BAR_BOTTOM = `calc(${SAFE_BOTTOM} + 0.75rem)`;
// Over the reader's own bottom bar (PhoneReaderBar.tsx), for the minimized pill.
const PILL_LIFTED = `calc(${SAFE_BOTTOM} + 4.75rem)`;

export interface PhoneAudiobookStageProps extends AudiobookStageProps {
  /** The reader's bottom bar is up: the minimized pill floats above it. */
  pillLifted?: boolean;
  /** Something over the reader owns its bottom edge (the lesson): no pill. */
  pillHidden?: boolean;
  /** What the shell's one back does while the stage is up, or null (nav-stack.ts resolveBack). */
  onBackChange?: (dismiss: (() => void) | null) => void;
}

export function PhoneAudiobookStage(props: PhoneAudiobookStageProps) {
  const {
    lecture,
    open,
    minimized,
    playing,
    rate,
    micActive,
    qaOpen,
    generating,
    onMinimize,
    onBackChange,
  } = props;
  const tr = useAudiobookText();
  const up = open && !minimized;

  const [shown, setShown] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<PhoneAudiobookSheetTab>("acts");
  const [board, setBoard] = useState(NO_BOARD_HINT);
  const [tapHint, setTapHint] = useState(false);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const tapHintTaken = useRef(false);
  const room = useKeyboardRoom();

  const activeActIndex = lecture
    ? Math.min(Math.max(0, lecture.cursor.actIndex), Math.max(0, lecture.acts.length - 1))
    : 0;
  const activeAct = lecture?.acts[activeActIndex] ?? null;
  const activeSentenceIndex = activeAct
    ? Math.min(Math.max(0, lecture!.cursor.sentenceIndex), Math.max(0, activeAct.sentences.length - 1))
    : 0;
  const activeSentence = activeAct?.sentences[activeSentenceIndex];
  const activeCardId = activeSentence?.cardId;

  const pinned = chromePinned({ playing, qaOpen, sheetOpen });
  const visible = up && (shown || pinned);
  const armed = useArmedWhenShown(visible);

  // Each time the stage comes back it comes back immersed, sheet closed.
  useEffect(() => {
    if (up) return;
    setShown(false);
    setSheetOpen(false);
  }, [up]);

  // The board line: a card narration has not reached before in this sitting.
  useEffect(() => {
    if (!up) return;
    setBoard((state) => observeBoardCard(state, activeCardId));
  }, [up, activeCardId]);
  useEffect(() => {
    if (!board.hint) return;
    const timer = setTimeout(() => setBoard(clearBoardHint), BOARD_HINT_MS);
    return () => clearTimeout(timer);
  }, [board.hint]);
  const hintCard = board.hint && !sheetOpen ? activeAct?.cards.find((card) => card.id === board.hint) : undefined;

  // Said once per device, the first time a lecture comes up here: with the bars
  // away there is nothing else on screen to say a tap does anything.
  const hasLecture = Boolean(lecture);
  useEffect(() => {
    if (!up || !hasLecture || tapHintTaken.current) return;
    tapHintTaken.current = true;
    if (takeAudiobookTapHint(browserPrefStore(window))) setTapHint(true);
  }, [up, hasLecture]);
  useEffect(() => {
    if (!tapHint) return;
    const timer = setTimeout(() => setTapHint(false), TAP_HINT_MS);
    return () => clearTimeout(timer);
  }, [tapHint]);

  // The shell's back: the sheet first, then an open question (the lecture goes
  // on), then back to the book with the lecture still going in the pill.
  const { onResumeFromQa } = props;
  const dismiss = useMemo(
    () =>
      !up
        ? null
        : sheetOpen
          ? () => setSheetOpen(false)
          : qaOpen
            ? onResumeFromQa
            : onMinimize,
    [up, sheetOpen, qaOpen, onResumeFromQa, onMinimize],
  );
  useEffect(() => {
    onBackChange?.(dismiss);
  }, [onBackChange, dismiss]);
  useEffect(() => () => onBackChange?.(null), [onBackChange]);

  if (!open) return null;

  if (minimized) {
    if (props.pillHidden) return null;
    return (
      <AudiobookMiniPill
        lecture={lecture}
        visible
        playing={playing}
        onPlayPause={props.onPlayPause}
        onExpand={props.onExpand}
        onClose={props.onClose}
        style={props.pillLifted ? { bottom: PILL_LIFTED } : undefined}
      />
    );
  }

  const title = lecture?.bookTitle || props.bookTitle?.trim() || tr("audiobook.stageLabel", "Lumen 讲书厅");

  if (!lecture) {
    const showError = Boolean(props.error) && !generating;
    return (
      <StageFrame title={title}>
        <TopBar shown armed onBack={onMinimize} onClose={props.onClose} backLabel={tr("audiobook.minimize", "收起看原书")} closeLabel={tr("audiobook.phone.end", "结束讲书")}>
          <span className="w-full truncate text-ui font-medium text-foreground">{title}</span>
        </TopBar>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          {showError ? (
            <div data-audiobook="stage-error" className="flex flex-col items-center gap-4">
              <p className="text-body font-medium text-foreground">
                {tr("audiobook.loadErrorTitle", "讲书准备未能完成")}
              </p>
              <p className="text-ui text-muted-foreground">{props.error}</p>
              <div className="flex items-center gap-2">
                {props.onRetry && (
                  <Button type="button" size="capsule" onClick={props.onRetry} data-audiobook-action="retry">
                    {tr("audiobook.retry", "重试备课")}
                  </Button>
                )}
                <Button type="button" variant="outline" size="capsule" onClick={props.onClose} data-audiobook-action="close-error">
                  {tr("audiobook.close", "关闭")}
                </Button>
              </div>
            </div>
          ) : (
            <div data-audiobook="stage-loading" className="flex flex-col items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-accent-line animate-pulse motion-reduce:animate-none">
                <IconHeadphones size={22} />
              </span>
              <p className="text-body font-medium text-foreground">
                {tr("audiobook.generating", "正在梳理全书脉络并准备第一幕…")}
              </p>
            </div>
          )}
        </div>
      </StageFrame>
    );
  }

  const openSheet = (tab: PhoneAudiobookSheetTab) => {
    setSheetTab(tab);
    setSheetOpen(true);
    setBoard(clearBoardHint);
    setTapHint(false);
  };

  const onTap = (event: MouseEvent) => {
    if (!isChromeTap(event.target)) return;
    setTapHint(false);
    // A tap on the lecture while a question is open closes it and the lecture
    // goes on from where it stopped.
    if (qaOpen) {
      onResumeFromQa();
      return;
    }
    if (pinned) return;
    setShown((on) => !on);
  };
  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    touchRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchMove = (event: TouchEvent) => {
    const start = touchRef.current;
    const touch = event.touches[0];
    if (!start || !touch || !isDrag(touch.clientX - start.x, touch.clientY - start.y)) return;
    touchRef.current = null;
    if (!pinned) setShown(false);
  };

  const voiceLine = props.voiceTranscript
    ? tr("audiobook.phone.listening", `正在听：“${props.voiceTranscript}”`, { text: props.voiceTranscript })
    : props.voiceFeedback;
  const actLabel = tr("audiobook.phone.actLabel", `第 ${activeActIndex + 1} 幕`, { index: activeActIndex + 1 });

  // While a question is open its field sits on the bottom edge, so the stage
  // keeps it over the keyboard and the home indicator.
  const keyboardPad = room.padding === undefined
    ? SAFE_BOTTOM
    : `calc(${SAFE_BOTTOM} + ${typeof room.padding === "number" ? `${room.padding}px` : room.padding})`;

  return (
    <StageFrame title={lecture.bookTitle} chrome={visible} paddingBottom={qaOpen ? keyboardPad : undefined}>
      <div
        className="relative min-h-0 flex-1"
        data-audiobook="phone-lecture"
        onClick={onTap}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
      >
        <TeleprompterPane
          bare
          seekable={false}
          starrable={false}
          act={activeAct}
          actIndex={activeActIndex}
          activeSentenceIndex={activeSentenceIndex}
          pinnedQas={lecture.pinnedQas}
          playing={playing}
          rate={rate}
          playhead={props.playhead}
          qaOpen={qaOpen}
          qaTurns={props.qaTurns}
          qaBusy={props.qaBusy}
          qaSpeaking={props.qaSpeaking}
          micActive={micActive}
          voiceTranscript={props.voiceTranscript}
          onSeekSentence={props.onSeekSentence}
          onToggleStar={props.onToggleStar}
          onJumpPage={props.onJumpPage}
          onSubmitQa={props.onSubmitQa}
          onResumeFromQa={props.onResumeFromQa}
          onToggleMic={props.onToggleMic}
          onVoiceUtterance={props.onVoiceUtterance}
          scrollStyle={{ paddingTop: TOP_ROOM, paddingBottom: qaOpen ? "1.25rem" : BOTTOM_ROOM }}
          liveButtonBottom={BOTTOM_ROOM}
          resumeByTap
          className="h-full"
        />
      </div>

      {micActive && !visible && (
        <span
          aria-hidden
          data-audiobook="mic-dot"
          className="pointer-events-none absolute right-4 z-20 h-2 w-2 rounded-full bg-accent-line opacity-70 ring-2 ring-background animate-pulse motion-reduce:animate-none"
          style={{ top: `calc(${SAFE_TOP} + 0.875rem)` }}
        />
      )}

      {hintCard && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 transition-[top] duration-slow ease-standard motion-reduce:transition-none"
          style={{ top: visible ? `calc(${SAFE_TOP} + 4rem)` : `calc(${SAFE_TOP} + 0.5rem)` }}
        >
          <button
            type="button"
            data-audiobook-action="board-hint"
            onClick={() => openSheet("board")}
            className={cn(
              CHROME_SURFACE,
              "pointer-events-auto flex h-9 max-w-full cursor-pointer items-center gap-1.5 px-3.5 text-caption font-medium text-foreground animate-page-fade",
            )}
          >
            <span className="inline-flex shrink-0 text-accent-line">
              <IconSparkle size={14} />
            </span>
            <span className="truncate">
              {tr("audiobook.phone.boardUpdate", `黑板更新：${hintCard.title}`, { title: hintCard.title })}
            </span>
          </button>
        </div>
      )}

      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-primary px-4.5 py-3 text-center text-[14px] leading-snug whitespace-nowrap text-primary-foreground opacity-0 shadow-overlay transition-opacity duration-300",
          tapHint && "opacity-90",
        )}
      >
        {tr("audiobook.phone.tapHint", "轻点屏幕，调出幕次和控制")}
      </div>

      <TopBar
        shown={visible}
        armed={armed}
        onBack={onMinimize}
        onClose={props.onClose}
        backLabel={tr("audiobook.minimize", "收起看原书")}
        closeLabel={tr("audiobook.phone.end", "结束讲书")}
      >
        <span className="flex w-full min-w-0 items-center gap-1.5 text-meta font-medium text-accent-line">
          <span className="truncate">{actLabel} · {lecture.bookTitle}</span>
          {generating && (
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent-line animate-pulse motion-reduce:animate-none" />
          )}
        </span>
        <span className="w-full truncate text-ui font-medium text-foreground">{activeAct?.title ?? lecture.bookTitle}</span>
      </TopBar>

      {voiceLine && !qaOpen && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-6 transition-[bottom] duration-slow ease-standard motion-reduce:transition-none"
          style={{ bottom: visible ? `calc(${SAFE_BOTTOM} + 5.25rem)` : `calc(${SAFE_BOTTOM} + 1rem)` }}
        >
          <span
            data-audiobook="voice-status"
            className={cn(CHROME_SURFACE, "max-w-full truncate px-3.5 py-1.5 text-caption font-medium text-accent-line")}
          >
            {voiceLine}
          </span>
        </div>
      )}

      {!qaOpen && (
        <nav
          data-audiobook-chrome="bottom"
          aria-label={tr("audiobook.phone.controls", "讲书控制")}
          aria-hidden={!visible || undefined}
          className={cn(
            CHROME_SURFACE,
            "absolute inset-x-3 z-20 mx-auto grid max-w-sm items-center px-2 py-1 transition-[translate,opacity] duration-[240ms] ease-out motion-reduce:transition-none",
            props.onToggleMic ? "grid-cols-5" : "grid-cols-4",
            (!visible || !armed) && "pointer-events-none",
            !visible && "translate-y-[calc(100%+0.75rem)] opacity-0",
          )}
          style={{ bottom: BAR_BOTTOM }}
          {...inertWhen(!visible)}
        >
          <BarKey
            label={tr("audiobook.phone.contents", "目录")}
            action="open-sheet"
            onClick={() => openSheet("acts")}
          >
            <IconOutline size={18} />
          </BarKey>
          <BarKey
            label={tr("audiobook.phone.speed", "倍速")}
            action="rate"
            onClick={() => props.onRateChange(nextRate(rate))}
          >
            <span data-audiobook-rate={rate} className="text-[13px] leading-[18px] font-semibold [font-variant-numeric:tabular-nums]">
              {rate.toFixed(1)}x
            </span>
          </BarKey>
          <div className="flex justify-center">
            <Button
              type="button"
              size="icon-touch"
              onClick={() => {
                setShown(true);
                props.onPlayPause();
              }}
              data-audiobook-action="play-pause"
              aria-label={playing ? tr("audiobook.pause", "暂停") : tr("audiobook.play", "播放")}
              className="h-12 w-12 rounded-full"
            >
              {playing ? <IconPause size={18} /> : <IconPlay size={18} />}
            </Button>
          </div>
          {props.onToggleMic && (
            <BarKey
              label={tr("audiobook.phone.voice", "语音")}
              action="toggle-mic"
              pressed={micActive}
              ariaLabel={micActive ? tr("audiobook.micOff", "静音随时插话") : tr("audiobook.micOn", "开启随时插话")}
              className={cn(micActive && "text-accent-line")}
              onClick={props.onToggleMic}
            >
              {micActive ? <IconMic size={18} /> : <IconMicOff size={18} />}
            </BarKey>
          )}
          <BarKey label={tr("audiobook.phone.ask", "提问")} action="open-qa" onClick={props.onOpenQa}>
            <IconKeyboard size={18} />
          </BarKey>
        </nav>
      )}

      <PhoneAudiobookSheet
        open={sheetOpen}
        tab={sheetTab}
        onTabChange={setSheetTab}
        onOpenChange={setSheetOpen}
        lecture={lecture}
        activeActIndex={activeActIndex}
        activeCardId={activeCardId}
        activeChainStepId={activeSentence?.chainStepId}
        playing={playing}
        generating={generating}
        onSeekAct={props.onSeekAct}
        onJumpPage={props.onJumpPage}
      />
    </StageFrame>
  );
}

function StageFrame(props: { title: string; chrome?: boolean; paddingBottom?: string; children: ReactNode }) {
  const tr = useAudiobookText();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr("audiobook.stageAria", `Lumen 讲书厅：${props.title}`, { title: props.title })}
      data-audiobook="stage"
      data-audiobook-form="phone"
      data-chrome={props.chrome === undefined ? undefined : props.chrome ? "shown" : "hidden"}
      className="animate-page-fade absolute inset-0 z-10 flex flex-col overflow-hidden bg-background text-foreground"
      style={props.paddingBottom ? { paddingBottom: props.paddingBottom } : undefined}
    >
      <OverlayLayer />
      {props.children}
    </div>
  );
}

function TopBar(props: {
  shown: boolean;
  armed: boolean;
  onBack: () => void;
  onClose: () => void;
  backLabel: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const hidden = !props.shown;
  return (
    <header
      data-audiobook-chrome="top"
      aria-hidden={hidden || undefined}
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-2 px-3 transition-[transform,opacity] duration-slow ease-standard motion-reduce:transition-none",
        hidden && "-translate-y-[calc(100%+0.5rem)] opacity-0",
      )}
      style={{ paddingTop: `calc(${SAFE_TOP} + 0.5rem)` }}
      {...inertWhen(hidden)}
    >
      <span className={cn(BAR_GROUP_TOUCH, !props.armed && "pointer-events-none")}>
        <Button
          type="button"
          variant="ghost"
          size="icon-touch"
          className={BAR_CONTROL}
          aria-label={props.backLabel}
          title={props.backLabel}
          data-audiobook-action="minimize"
          onClick={props.onBack}
        >
          <IconChevronLeft size={20} />
        </Button>
      </span>
      <span
        className={cn(
          BAR_GROUP_TOUCH,
          "h-11 min-w-0 flex-1 shrink flex-col items-start justify-center gap-0 px-4",
          !props.armed && "pointer-events-none",
        )}
      >
        {props.children}
      </span>
      <span className={cn(BAR_GROUP_TOUCH, !props.armed && "pointer-events-none")}>
        <Button
          type="button"
          variant="ghost"
          size="icon-touch"
          className={BAR_CONTROL}
          aria-label={props.closeLabel}
          title={props.closeLabel}
          data-audiobook-action="close"
          onClick={props.onClose}
        >
          <IconClose size={16} />
        </Button>
      </span>
    </header>
  );
}

function BarKey(props: {
  label: string;
  action: string;
  ariaLabel?: string;
  pressed?: boolean;
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-audiobook-action={props.action}
      aria-label={props.ariaLabel ?? props.label}
      aria-pressed={props.pressed}
      title={props.label}
      onClick={props.onClick}
      className={cn(
        "relative h-auto min-h-11 min-w-0 flex-col gap-0.5 rounded-full py-1 text-[11px] font-normal text-muted-foreground",
        props.className,
      )}
    >
      {props.children}
      <span aria-hidden>{props.label}</span>
    </Button>
  );
}
