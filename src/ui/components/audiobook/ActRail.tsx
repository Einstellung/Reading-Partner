import { cn } from "../lib/utils";
import { useAudiobookText } from "./i18n";
import type { AudiobookAct } from "./types";

export interface ActRailProps {
  acts: AudiobookAct[];
  activeActIndex: number;
  onSeekAct: (actIndex: number) => void;
  className?: string;
}

export function ActRail({
  acts,
  activeActIndex,
  onSeekAct,
  className,
}: ActRailProps) {
  const tr = useAudiobookText();

  return (
    <nav
      aria-label={tr("audiobook.actRail", "讲书幕次导航")}
      data-audiobook="act-rail"
      className={cn(
        "flex w-full items-stretch gap-2 overflow-x-auto border-b border-border-subtle bg-muted-faint px-4 py-2.5",
        className,
      )}
    >
      {acts.map((act, idx) => {
        const isActive = idx === activeActIndex;
        const isReady = act.status === "ready";
        const isGenerating = act.status === "generating";
        const isError = act.status === "error";
        const clickable = isReady;

        return (
          <button
            key={act.id}
            type="button"
            disabled={!clickable}
            onClick={() => {
              if (clickable) onSeekAct(idx);
            }}
            data-audiobook-act={idx}
            data-act-status={act.status}
            aria-current={isActive ? "step" : undefined}
            className={cn(
              "group flex min-h-11 min-w-36 shrink-0 flex-col justify-between rounded-xl border px-3 py-2 text-left transition-transform duration-fast ease-standard",
              clickable
                ? "cursor-pointer active:scale-95"
                : "cursor-default opacity-65",
              isActive
                ? "border-accent-line bg-card text-foreground shadow-raised"
                : isReady
                  ? "border-border-soft bg-background text-foreground can-hover:hover:border-border can-hover:hover:bg-card"
                  : "border-border-faint bg-muted-soft text-muted-foreground",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  "text-meta font-semibold tracking-wide",
                  isActive ? "text-accent-line" : "text-faint-foreground",
                )}
              >
                {tr("audiobook.actLabel", `第 ${act.index + 1} 幕`, {
                  index: act.index + 1,
                })}
              </span>
              <span className="flex items-center gap-1.5 text-meta text-faint-foreground">
                {isGenerating && (
                  <span
                    data-act-pulse="generating"
                    aria-label={tr("audiobook.actGenerating", "生成中")}
                    className="inline-block h-2 w-2 rounded-full bg-accent-line animate-pulse"
                  />
                )}
                {isError && (
                  <span
                    aria-label={tr("audiobook.actError", "生成失败")}
                    className="inline-block h-2 w-2 rounded-full bg-destructive"
                  />
                )}
                {isReady && (
                  <span
                    className={cn(
                      "inline-block h-1.5 w-1.5 rounded-full",
                      isActive ? "bg-accent-line" : "bg-border",
                    )}
                  />
                )}
                <span>{act.durationMinutes}m</span>
              </span>
            </div>

            <div className="mt-1 truncate text-caption font-medium">
              {act.title}
            </div>
          </button>
        );
      })}
    </nav>
  );
}
