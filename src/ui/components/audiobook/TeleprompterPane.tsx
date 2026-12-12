import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  estimateSpeechDurationMs,
  type AudiobookPlaybackRate,
} from "../../../reading/audiobook";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useAudiobookText } from "./i18n";
import { IconMic, IconMicOff, IconPlay, IconSend, IconStar } from "./icons";
import type {
  AudiobookAct,
  AudiobookPinnedQa,
  AudiobookQaTurn,
  AudiobookSentence,
} from "./types";

export interface TeleprompterPaneProps {
  act: AudiobookAct | null;
  actIndex: number;
  activeSentenceIndex: number;
  pinnedQas: AudiobookPinnedQa[];
  playing?: boolean;
  rate?: number;
  qaOpen?: boolean;
  qaTurns?: AudiobookQaTurn[];
  qaBusy?: boolean;
  micActive?: boolean;
  voiceTranscript?: string | null;
  onSeekSentence: (actIndex: number, sentenceIndex: number) => void;
  onToggleStar: (actId: string, sentenceId: string) => void;
  onJumpPage?: (page: number) => void;
  onSubmitQa?: (question: string) => void;
  onResumeFromQa?: () => void;
  onToggleMic?: () => void;
  onVoiceUtterance?: (text: string) => void;
  className?: string;
}

interface IndexedSentence {
  sentence: AudiobookSentence;
  index: number;
  pins: AudiobookPinnedQa[];
}

interface ProseParagraphBlock {
  kind: "prose";
  key: string;
  items: IndexedSentence[];
}

interface ActiveSentenceBlock {
  kind: "active";
  key: string;
  item: IndexedSentence;
}

interface PreviewSentenceBlock {
  kind: "preview";
  key: string;
  item: IndexedSentence;
}

type StreamBlock =
  | ProseParagraphBlock
  | ActiveSentenceBlock
  | PreviewSentenceBlock;

function toPlaybackRate(rate: number | undefined): AudiobookPlaybackRate {
  if (rate === 1.2 || rate === 1.5) return rate;
  return 1;
}

function buildStreamBlocks(
  act: AudiobookAct,
  activeSentenceIndex: number,
  pinnedQas: AudiobookPinnedQa[],
  qaOpen: boolean,
): StreamBlock[] {
  const blocks: StreamBlock[] = [];
  const total = act.sentences.length;
  if (total === 0) return blocks;

  const clampedActive = Math.min(Math.max(0, activeSentenceIndex), total - 1);
  const visibleEnd = qaOpen
    ? clampedActive
    : Math.min(total - 1, clampedActive + 1);

  let currentProse: IndexedSentence[] = [];
  let currentCardId: string | null = null;

  const flushProse = () => {
    if (currentProse.length === 0) return;
    blocks.push({
      kind: "prose",
      key: `prose-${currentProse[0].sentence.id}`,
      items: currentProse,
    });
    currentProse = [];
    currentCardId = null;
  };

  for (let i = 0; i <= visibleEnd; i++) {
    const sentence = act.sentences[i];
    const pins = pinnedQas.filter(
      (qa) => qa.actId === act.id && qa.sentenceId === sentence.id,
    );
    const entry: IndexedSentence = { sentence, index: i, pins };

    if (i === clampedActive) {
      flushProse();
      blocks.push({ kind: "active", key: `active-${sentence.id}`, item: entry });
      continue;
    }

    if (i > clampedActive) {
      flushProse();
      blocks.push({
        kind: "preview",
        key: `preview-${sentence.id}`,
        item: entry,
      });
      continue;
    }

    if (currentCardId !== null && currentCardId !== sentence.cardId) {
      flushProse();
    }
    currentCardId = sentence.cardId;
    currentProse.push(entry);
    if (pins.length > 0) {
      flushProse();
    }
  }

  flushProse();
  return blocks;
}

function InlineQaConversation({
  turns,
  label,
  busy,
}: {
  turns: AudiobookQaTurn[];
  label?: string;
  busy?: boolean;
}) {
  return (
    <div className="my-1 flex flex-col gap-2.5 border-l-2 border-accent-line pl-4">
      {label && (
        <span className="text-meta font-medium text-accent-line">{label}</span>
      )}
      {turns.map((turn, idx) =>
        turn.role === "user" ? (
          <div
            key={`${turn.createdAt}-${idx}`}
            data-qa-role="user"
            className="ml-auto max-w-md rounded-2xl bg-secondary px-3.5 py-2 text-ui leading-relaxed text-secondary-foreground"
          >
            {turn.text}
          </div>
        ) : (
          <div
            key={`${turn.createdAt}-${idx}`}
            data-qa-role="ai"
            className="max-w-xl rounded-2xl border border-border-subtle bg-muted-faint px-3.5 py-2.5 text-ui leading-relaxed text-foreground"
          >
            {turn.text}
          </div>
        ),
      )}
      {busy && (
        <div className="max-w-md rounded-2xl border border-border-subtle bg-muted-faint px-3.5 py-2 text-caption text-muted-foreground animate-pulse">
          Lumen 正在结合原书思考回答…
        </div>
      )}
    </div>
  );
}

export function TeleprompterPane({
  act,
  actIndex,
  activeSentenceIndex,
  pinnedQas,
  playing = false,
  rate = 1,
  qaOpen = false,
  qaTurns = [],
  qaBusy = false,
  micActive = false,
  voiceTranscript,
  onSeekSentence,
  onToggleStar,
  onSubmitQa,
  onResumeFromQa,
  onToggleMic,
  onVoiceUtterance,
  className,
}: TeleprompterPaneProps) {
  const tr = useAudiobookText();
  const [draft, setDraft] = useState("");
  const activeRef = useRef<HTMLDivElement | null>(null);
  const qaEndRef = useRef<HTMLDivElement | null>(null);
  const demoVoiceChips =
    import.meta.env?.VITE_DEMO === "1" && Boolean(onVoiceUtterance);

  const actId = act?.id ?? "";
  const activeSentence = act?.sentences[activeSentenceIndex];
  const activeSentenceId = activeSentence?.id ?? "";
  const activeText = activeSentence?.text ?? "";
  const speechRate = toPlaybackRate(rate);

  const activeChars = useMemo(() => Array.from(activeText), [activeText]);
  const featherWidth = 3.5;
  const maxFrontier = activeChars.length + featherWidth;

  // Floating-point ink frontier across characters ("浸墨渐显"): smoothly inks each
  // glyph from faint mist (0.28) to full paper-and-moss ink (1.0) with 0px layout shift.
  const [inkFrontier, setInkFrontier] = useState(0);
  const progressRef = useRef({ key: "", frontier: 0 });

  const sentenceKey = `${actId}:${activeSentenceId}`;
  useEffect(() => {
    if (progressRef.current.key !== sentenceKey) {
      progressRef.current = { key: sentenceKey, frontier: 0 };
      setInkFrontier(0);
    }
  }, [sentenceKey]);

  useEffect(() => {
    if (!playing || qaOpen || activeChars.length === 0) return;
    const durationMs = Math.max(400, estimateSpeechDurationMs(activeText, speechRate));
    const speedPerMs = maxFrontier / durationMs;
    const startNow = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    let lastTick = startNow();
    let lastPaint = lastTick;

    if (typeof requestAnimationFrame === "function") {
      let rafId = 0;
      const step = (now: number) => {
        const dt = Math.max(0, Math.min(200, now - lastTick));
        lastTick = now;
        const next = Math.min(maxFrontier, progressRef.current.frontier + dt * speedPerMs);
        progressRef.current.frontier = next;
        if (now - lastPaint >= 36 || next >= maxFrontier) {
          lastPaint = now;
          setInkFrontier(next);
        }
        if (next < maxFrontier) {
          rafId = requestAnimationFrame(step);
        }
      };
      rafId = requestAnimationFrame(step);
      return () => cancelAnimationFrame(rafId);
    }

    const timer = setInterval(() => {
      const now = startNow();
      const dt = Math.max(0, Math.min(200, now - lastTick));
      lastTick = now;
      const next = Math.min(maxFrontier, progressRef.current.frontier + dt * speedPerMs);
      progressRef.current.frontier = next;
      setInkFrontier(next);
      if (next >= maxFrontier) clearInterval(timer);
    }, 45);
    return () => clearInterval(timer);
  }, [playing, qaOpen, activeText, activeChars.length, speechRate, sentenceKey, maxFrontier]);

  useEffect(() => {
    const target = qaOpen ? qaEndRef.current : activeRef.current;
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [actIndex, activeSentenceIndex, qaOpen, qaTurns.length]);

  const blocks = useMemo(
    () =>
      act
        ? buildStreamBlocks(act, activeSentenceIndex, pinnedQas, qaOpen)
        : [],
    [act, activeSentenceIndex, pinnedQas, qaOpen],
  );

  if (!act) {
    return (
      <section
        aria-label={tr("audiobook.teleprompter", "讲书内容流")}
        data-audiobook="teleprompter"
        className={cn(
          "flex items-center justify-center rounded-2xl border border-border-soft bg-card p-6 text-ui text-muted-foreground",
          className,
        )}
      >
        {tr("audiobook.noActSelected", "请选择已就绪的一幕开始收听")}
      </section>
    );
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || qaBusy || !onSubmitQa) return;
    onSubmitQa(trimmed);
    setDraft("");
  };

  const renderInlinePins = (pins: AudiobookPinnedQa[]) =>
    pins.map((pin) => (
      <div
        key={pin.id}
        data-pinned-qa-inline={pin.id}
        className="my-3 flex flex-col gap-2"
      >
        <InlineQaConversation
          turns={
            pin.turns.length > 0
              ? pin.turns
              : [
                  {
                    role: "user",
                    text: pin.question,
                    createdAt: pin.createdAt,
                  },
                  {
                    role: "ai",
                    text: pin.summary,
                    createdAt: pin.createdAt + 1,
                  },
                ]
          }
          label={`${tr("audiobook.pinnedPrefix", "插话问答")} · ${pin.question}`}
        />
        <div className="flex items-center gap-2 py-1 text-meta text-faint-foreground">
          <span className="h-px flex-1 bg-border-faint" />
          <span>{tr("audiobook.backToLectureDivider", "继续讲书")}</span>
          <span className="h-px flex-1 bg-border-faint" />
        </div>
      </div>
    ));

  const renderStarChip = (sentence: AudiobookSentence) => (
    <button
      type="button"
      onClick={() => onToggleStar(act.id, sentence.id)}
      data-star-sentence={sentence.id}
      aria-label={
        sentence.starred
          ? tr("audiobook.unstarSentence", "取消收藏该句")
          : tr("audiobook.starSentence", "收藏该句")
      }
      aria-pressed={Boolean(sentence.starred)}
      className={cn(
        "ml-1 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full align-middle transition-opacity duration-fast",
        sentence.starred
          ? "text-accent-line opacity-100"
          : "text-muted-foreground opacity-0 group-hover/sent:opacity-80 focus:opacity-100 can-hover:hover:text-foreground",
      )}
    >
      <IconStar size={12} filled={Boolean(sentence.starred)} />
    </button>
  );

  return (
    <section
      aria-label={tr("audiobook.teleprompter", "讲书内容流")}
      data-audiobook="teleprompter"
      className={cn(
        "flex h-full min-h-0 flex-col rounded-2xl border border-border-soft bg-card",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border-faint px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-headline font-semibold text-foreground">
            {act.title}
          </h2>
          {act.subtitle && (
            <p className="mt-0.5 truncate text-caption text-muted-foreground">
              {act.subtitle}
            </p>
          )}
        </div>
        <span className="shrink-0 text-meta text-faint-foreground">
          {Math.min(activeSentenceIndex + 1, act.sentences.length)} /{" "}
          {act.sentences.length}
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {act.sentences.length === 0 ? (
          <div className="py-10 text-center text-ui text-muted-foreground">
            {act.status === "generating"
              ? tr("audiobook.generatingScript", "正在梳理这一幕内容…")
              : tr("audiobook.emptyScript", "这一幕还没有内容")}
          </div>
        ) : (
          blocks.map((block) => {
            if (block.kind === "prose") {
              const lastItem = block.items[block.items.length - 1];
              return (
                <div key={block.key} className="space-y-3 pl-4">
                  <p className="text-body leading-loose text-foreground">
                    {block.items.map(({ sentence, index }) => (
                      <span
                        key={sentence.id}
                        data-sentence-id={sentence.id}
                        data-sentence-index={index}
                        className="group/sent inline"
                      >
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={() => onSeekSentence(actIndex, index)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSeekSentence(actIndex, index);
                            }
                          }}
                          data-sentence-seek={sentence.id}
                          className="cursor-pointer rounded px-0.5 transition-colors can-hover:hover:bg-muted-faint"
                        >
                          {sentence.text}
                        </span>
                        {renderStarChip(sentence)}
                        {" "}
                      </span>
                    ))}
                  </p>
                  {lastItem.pins.length > 0 && renderInlinePins(lastItem.pins)}
                </div>
              );
            }

            if (block.kind === "active") {
              const { sentence, index, pins } = block.item;
              const chars = Array.from(sentence.text);
              const atRest = !playing && inkFrontier <= 0.01;

              return (
                <div
                  key={block.key}
                  ref={activeRef}
                  data-sentence-id={sentence.id}
                  data-sentence-index={index}
                  aria-current="step"
                  className="space-y-3"
                >
                  <p className="group/sent relative pl-4 text-body leading-loose text-foreground">
                    <span
                      aria-hidden="true"
                      data-reading-cursor="true"
                      data-reading-style="ink-bloom"
                      className={cn(
                        "absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent-line transition-opacity duration-base",
                        playing && !qaOpen ? "animate-pulse opacity-90" : "opacity-40",
                      )}
                    />
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={() => onSeekSentence(actIndex, index)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSeekSentence(actIndex, index);
                        }
                      }}
                      data-sentence-seek={sentence.id}
                      className="cursor-pointer"
                    >
                      {chars.map((ch, idx) => {
                        let opacity = 0.88;
                        if (!atRest) {
                          const delta = inkFrontier - idx;
                          if (delta <= 0) opacity = 0.28;
                          else if (delta < featherWidth) {
                            const t = delta / featherWidth;
                            opacity = 0.28 + 0.72 * (1 - (1 - t) * (1 - t));
                          } else {
                            opacity = 1;
                          }
                        }
                        return (
                          <span key={idx} style={{ opacity }}>
                            {ch}
                          </span>
                        );
                      })}
                    </span>
                    {renderStarChip(sentence)}
                  </p>

                  {pins.length > 0 && (
                    <div className="pl-4">{renderInlinePins(pins)}</div>
                  )}

                  {qaOpen && (
                    <div
                      ref={qaEndRef}
                      data-audiobook="qa-drawer"
                      aria-label={tr("audiobook.qaDrawerTitle", "插话问答")}
                      className="space-y-3 pt-1 pl-4"
                    >
                      {qaTurns.length === 0 && !qaBusy ? (
                        <div className="border-l-2 border-accent-line pl-4 text-caption text-muted-foreground">
                          {tr(
                            "audiobook.qaEmptyHint",
                            "刚才停在这里，直接说出你的疑问，说完「OK，我懂了」就会继续讲。",
                          )}
                        </div>
                      ) : (
                        <InlineQaConversation
                          turns={qaTurns}
                          busy={qaBusy}
                          label={tr("audiobook.qaInlineTitle", "随时插话")}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            }

            // block.kind === "preview" (2B: soft faded 1-sentence preview)
            const { sentence, index } = block.item;
            return (
              <p
                key={block.key}
                data-sentence-id={sentence.id}
                data-sentence-index={index}
                data-sentence-preview="true"
                className="pl-4 text-body leading-loose text-foreground opacity-25 transition-opacity duration-base can-hover:hover:opacity-65"
              >
                <span
                  role="button"
                  tabIndex={0}
                  onClick={() => onSeekSentence(actIndex, index)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSeekSentence(actIndex, index);
                    }
                  }}
                  data-sentence-seek={sentence.id}
                  className="cursor-pointer"
                >
                  {sentence.text}
                </span>
              </p>
            );
          })
        )}
      </div>

      {qaOpen && (
        <div className="shrink-0 space-y-2 border-t border-border-faint bg-card px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
              {micActive ? (
                <span className="inline-flex shrink-0 text-accent-line animate-pulse">
                  <IconMic size={14} />
                </span>
              ) : (
                <span className="inline-flex shrink-0 text-muted-foreground">
                  <IconMicOff size={14} />
                </span>
              )}
              <span className="truncate font-medium text-foreground">
                {voiceTranscript
                  ? `正在听：“${voiceTranscript}”`
                  : micActive
                    ? tr(
                        "audiobook.qaVoiceListeningHeader",
                        "正在听你追问 · 说「OK，我懂了」原地继续讲",
                      )
                    : tr("audiobook.qaDrawerHeader", "插话提问 · 已暂停")}
              </span>
            </div>

            {onResumeFromQa && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-audiobook-action="resume-from-qa"
                onClick={onResumeFromQa}
                className="gap-1.5 rounded-full px-3 text-caption font-medium text-muted-foreground hover:text-foreground"
              >
                <IconPlay size={11} />
                <span>
                  {micActive
                    ? tr("audiobook.resumeVoiceHint", "说「OK 我懂了」继续")
                    : tr("audiobook.resumeLecture", "懂了，继续讲书")}
                </span>
              </Button>
            )}
          </div>

          {demoVoiceChips && (
            <div
              data-audiobook="qa-voice-demo-strip"
              className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground"
            >
              <span>模拟口令：</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-voice-demo="resume"
                onClick={() => onVoiceUtterance?.("OK，我懂了")}
                className="rounded-full"
              >
                “OK，我懂了”
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-voice-demo="followup"
                onClick={() => onVoiceUtterance?.("那美国为什么愿意长期逆差？")}
                className="rounded-full"
              >
                “那美国为什么愿意长期逆差？”
              </Button>
            </div>
          )}

          {onSubmitQa && (
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              {onToggleMic && (
                <Button
                  type="button"
                  variant={micActive ? "soft-selected" : "outline"}
                  size="icon"
                  aria-label={
                    micActive
                      ? tr("audiobook.micOff", "关闭语音追问")
                      : tr("audiobook.micOn", "开启语音追问")
                  }
                  aria-pressed={micActive}
                  data-audiobook-action="toggle-mic"
                  onClick={onToggleMic}
                >
                  {micActive ? <IconMic size={16} /> : <IconMicOff size={16} />}
                </Button>
              )}

              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={tr("audiobook.qaPlaceholder", "也可在这里打字追问…")}
                aria-label={tr("audiobook.qaInputLabel", "输入你的追问")}
                disabled={qaBusy}
              />

              <Button
                type="submit"
                variant="default"
                size="icon"
                disabled={qaBusy || draft.trim().length === 0}
                aria-label={tr("audiobook.qaSubmit", "发送提问")}
                data-audiobook-action="submit-qa"
              >
                <IconSend size={16} />
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
