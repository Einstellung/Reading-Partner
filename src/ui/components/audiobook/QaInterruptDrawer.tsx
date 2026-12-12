import { useState, type FormEvent } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useAudiobookText } from "./i18n";
import { IconMic, IconMicOff, IconPlay, IconSend } from "./icons";
import type { AudiobookQaTurn } from "./types";

export interface QaInterruptDrawerProps {
  open: boolean;
  anchorSentenceText?: string;
  qaTurns: AudiobookQaTurn[];
  qaBusy: boolean;
  micActive: boolean;
  voiceTranscript?: string | null;
  onSubmitQa: (question: string) => void;
  onResumeFromQa: () => void;
  onToggleMic?: () => void;
  onVoiceUtterance?: (text: string) => void;
  className?: string;
}

export function QaInterruptDrawer({
  open,
  anchorSentenceText,
  qaTurns,
  qaBusy,
  micActive,
  voiceTranscript,
  onSubmitQa,
  onResumeFromQa,
  onToggleMic,
  onVoiceUtterance,
  className,
}: QaInterruptDrawerProps) {
  const tr = useAudiobookText();
  const [draft, setDraft] = useState("");
  const demoVoiceChips = import.meta.env?.VITE_DEMO === "1" && Boolean(onVoiceUtterance);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || qaBusy) return;
    onSubmitQa(trimmed);
    setDraft("");
  };

  return (
    <aside
      aria-label={tr("audiobook.qaDrawerTitle", "插话提问")}
      data-audiobook="qa-drawer"
      className={cn(
        "flex h-full min-h-0 flex-col rounded-2xl border border-accent-line bg-card shadow-overlay",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 text-ui font-semibold text-foreground">
          {micActive ? (
            <span className="inline-flex shrink-0 text-accent-line animate-pulse">
              <IconMic size={16} />
            </span>
          ) : (
            <span className="inline-flex shrink-0 text-muted-foreground">
              <IconMicOff size={16} />
            </span>
          )}
          <span className="truncate">
            {micActive
              ? tr(
                  "audiobook.qaVoiceListeningHeader",
                  "随时继续追问 · 说「OK，我懂了」自动收起",
                )
              : tr("audiobook.qaDrawerHeader", "插话提问 · 暂停中")}
          </span>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          data-audiobook-action="resume-from-qa"
          onClick={onResumeFromQa}
          className="gap-1.5 rounded-full px-3.5 text-caption font-medium text-muted-foreground hover:text-foreground"
        >
          <IconPlay size={12} />
          <span>
            {micActive
              ? tr("audiobook.resumeVoiceHint", "说「OK 我懂了」继续")
              : tr("audiobook.resumeLecture", "懂了，继续讲书")}
          </span>
        </Button>
      </div>

      {voiceTranscript && (
        <div className="border-b border-border-faint bg-secondary px-4 py-1.5 text-caption font-medium text-accent-line">
          正在听：“{voiceTranscript}”
        </div>
      )}

      {anchorSentenceText && (
        <div
          data-qa-anchor="true"
          className="border-b border-border-faint bg-muted-faint px-4 py-2.5 text-caption text-muted-foreground"
        >
          <span className="mr-1.5 font-medium text-accent-line">
            {tr("audiobook.qaAnchorLabel", "刚才停在这里：")}
          </span>
          <span>“{anchorSentenceText}”</span>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3">
        {qaTurns.length === 0 ? (
          <p className="my-auto text-center text-ui text-muted-foreground">
            {tr(
              "audiobook.qaEmptyHint",
              "对这一段有疑问？直接输入问题或语音追问 Lumen。",
            )}
          </p>
        ) : (
          qaTurns.map((turn, idx) => (
            <div
              key={`${turn.createdAt}-${idx}`}
              data-qa-role={turn.role}
              className={cn(
                "max-w-lg rounded-2xl px-3.5 py-2.5 text-ui",
                turn.role === "user"
                  ? "self-end bg-secondary text-secondary-foreground"
                  : "self-start border border-border-subtle bg-muted-faint text-foreground",
              )}
            >
              {turn.text}
            </div>
          ))
        )}
        {qaBusy && (
          <div className="self-start rounded-2xl border border-border-subtle bg-muted-faint px-3.5 py-2 text-caption text-muted-foreground animate-pulse">
            {tr("audiobook.qaThinking", "Lumen 正在思考并结合原文回答…")}
          </div>
        )}
      </div>

      {demoVoiceChips && (
        <div
          data-audiobook="qa-voice-demo-strip"
          className="flex flex-wrap items-center gap-2 border-t border-border-faint bg-muted-faint px-4 py-2 text-caption text-muted-foreground"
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

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-border-subtle px-4 py-3"
      >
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
          placeholder={tr("audiobook.qaPlaceholder", "问 Lumen 一个问题…")}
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
    </aside>
  );
}
