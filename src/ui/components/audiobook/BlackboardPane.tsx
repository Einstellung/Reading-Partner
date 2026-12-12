import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { surfaceVariants } from "../ui/surface";
import { useAudiobookText } from "./i18n";
import { IconHeadphones, IconSparkle } from "./icons";
import type {
  AudiobookAct,
  AudiobookBoardCard,
  AudiobookChainCard,
  AudiobookEvidenceCard,
  AudiobookThesisCard,
} from "./types";

export interface BlackboardPaneProps {
  act: AudiobookAct | null;
  activeCardId?: string;
  activeChainStepId?: string;
  playing?: boolean;
  generating?: boolean;
  companionSlot?: ReactNode;
  onJumpPage: (page: number) => void;
  className?: string;
}

function PageChips({
  pages,
  onJumpPage,
}: {
  pages?: number[];
  onJumpPage: (page: number) => void;
}) {
  if (!pages || pages.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {pages.map((page) => (
        <Button
          key={page}
          type="button"
          variant="secondary"
          size="xs"
          data-page-chip={page}
          onClick={() => onJumpPage(page)}
          className="rounded-full px-2.5 py-1 text-meta font-medium text-accent-line"
        >
          p.{page}
        </Button>
      ))}
    </div>
  );
}

function ThesisCardView({
  card,
  active,
  onJumpPage,
  defaultEyebrow,
}: {
  card: AudiobookThesisCard;
  active: boolean;
  onJumpPage: (page: number) => void;
  defaultEyebrow: string;
}) {
  return (
    <article
      data-card-kind="thesis"
      data-card-id={card.id}
      data-card-active={active ? "true" : "false"}
      className={cn(
        surfaceVariants({ variant: "card" }),
        "p-4 transition-opacity duration-fast ease-standard",
        active ? "border-accent-line ring-1 ring-accent-line/30" : "opacity-90",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Badge variant="neutral">{card.eyebrow ?? defaultEyebrow}</Badge>
      </div>
      <h3 className="mt-2.5 text-headline font-semibold text-foreground">
        {card.title}
      </h3>
      <p className="mt-2 text-body text-foreground">{card.thesis}</p>
      <div className="mt-3 rounded-r-lg border-l-2 border-accent-line bg-muted-faint px-3 py-2 text-ui text-muted-foreground">
        {card.takeaway}
      </div>
      <PageChips pages={card.pages} onJumpPage={onJumpPage} />
    </article>
  );
}

function ChainCardView({
  card,
  active,
  activeChainStepId,
  onJumpPage,
  defaultEyebrow,
}: {
  card: AudiobookChainCard;
  active: boolean;
  activeChainStepId?: string;
  onJumpPage: (page: number) => void;
  defaultEyebrow: string;
}) {
  const hasSteps = Boolean(card.steps && card.steps.length > 0);
  const hasColumns = Boolean(card.columns && card.columns.length > 0);

  return (
    <article
      data-card-kind="chain"
      data-card-id={card.id}
      data-card-active={active ? "true" : "false"}
      className={cn(
        surfaceVariants({ variant: "card" }),
        "p-4 transition-opacity duration-fast ease-standard",
        active ? "border-accent-line ring-1 ring-accent-line/30" : "opacity-90",
      )}
    >
      <Badge variant="neutral">{card.eyebrow ?? defaultEyebrow}</Badge>
      <h3 className="mt-2.5 text-headline font-semibold text-foreground">
        {card.title}
      </h3>

      {hasSteps && (
        <ol className="mt-3 flex flex-col gap-2">
          {card.steps!.map((step, index) => {
            const stepActive = activeChainStepId === step.id;
            return (
              <li
                key={step.id}
                data-chain-step-id={step.id}
                data-step-active={stepActive ? "true" : "false"}
                className={cn(
                  "relative rounded-xl border px-3 py-2.5 transition-opacity duration-fast ease-standard",
                  stepActive
                    ? "border-accent-line bg-secondary-faint text-foreground"
                    : "border-border-subtle bg-muted-faint text-muted-foreground",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-meta font-semibold",
                      stepActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-secondary-foreground",
                    )}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-ui font-semibold text-foreground">
                      {step.label}
                    </div>
                    <div className="mt-0.5 text-caption text-muted-foreground">
                      {step.detail}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {hasColumns && (
        <div
          data-chain-comparison="true"
          className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        >
          {card.columns!.map((col) => (
            <div
              key={col.heading}
              className="rounded-xl border border-border-subtle bg-muted-faint p-3"
            >
              <div className="text-ui font-semibold text-foreground">
                {col.heading}
              </div>
              <ul className="mt-2 flex flex-col gap-1.5">
                {col.points.map((point, idx) => (
                  <li
                    key={`${col.heading}-${idx}`}
                    className="flex items-start gap-1.5 text-caption text-muted-foreground"
                  >
                    <span className="mt-1.5 inline-block h-1 w-1 shrink-0 rounded-full bg-accent-line" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <PageChips pages={card.pages} onJumpPage={onJumpPage} />
    </article>
  );
}

function EvidenceCardView({
  card,
  active,
  onJumpPage,
  defaultEyebrow,
}: {
  card: AudiobookEvidenceCard;
  active: boolean;
  onJumpPage: (page: number) => void;
  defaultEyebrow: string;
}) {
  return (
    <article
      data-card-kind="evidence"
      data-card-id={card.id}
      data-card-active={active ? "true" : "false"}
      className={cn(
        surfaceVariants({ variant: "card" }),
        "p-4 transition-opacity duration-fast ease-standard",
        active ? "border-accent-line ring-1 ring-accent-line/30" : "opacity-90",
      )}
    >
      <Badge variant="info">{card.eyebrow ?? defaultEyebrow}</Badge>
      <h3 className="mt-2.5 text-headline font-semibold text-foreground">
        {card.title}
      </h3>

      {card.quote && (
        <blockquote className="mt-3 rounded-r-xl border-l-2 border-accent-line bg-muted-faint px-3.5 py-2.5 text-ui italic text-foreground">
          “{card.quote}”
          {card.attribution && (
            <footer className="mt-1.5 not-italic text-caption text-muted-foreground">
              — {card.attribution}
            </footer>
          )}
        </blockquote>
      )}

      {!card.quote && card.attribution && (
        <p className="mt-2 text-caption text-muted-foreground">
          — {card.attribution}
        </p>
      )}

      {(card.figureId || card.figureCaption) && (
        <div
          data-evidence-figure={card.figureId ?? "figure"}
          className="mt-3 rounded-xl border border-border-subtle bg-muted-soft px-3 py-2.5"
        >
          {card.figureId && (
            <div className="text-meta font-semibold uppercase tracking-wide text-accent-line">
              {card.figureId}
            </div>
          )}
          {card.figureCaption && (
            <p className="mt-1 text-caption text-muted-foreground">
              {card.figureCaption}
            </p>
          )}
        </div>
      )}

      <PageChips pages={card.pages} onJumpPage={onJumpPage} />
    </article>
  );
}

function renderCard(
  card: AudiobookBoardCard,
  opts: {
    activeCardId?: string;
    activeChainStepId?: string;
    onJumpPage: (page: number) => void;
    thesisEyebrow: string;
    chainEyebrow: string;
    evidenceEyebrow: string;
  },
) {
  const active = opts.activeCardId === card.id;
  switch (card.kind) {
    case "thesis":
      return (
        <ThesisCardView
          key={card.id}
          card={card}
          active={active}
          onJumpPage={opts.onJumpPage}
          defaultEyebrow={opts.thesisEyebrow}
        />
      );
    case "chain":
      return (
        <ChainCardView
          key={card.id}
          card={card}
          active={active}
          activeChainStepId={opts.activeChainStepId}
          onJumpPage={opts.onJumpPage}
          defaultEyebrow={opts.chainEyebrow}
        />
      );
    case "evidence":
      return (
        <EvidenceCardView
          key={card.id}
          card={card}
          active={active}
          onJumpPage={opts.onJumpPage}
          defaultEyebrow={opts.evidenceEyebrow}
        />
      );
  }
}

export function BlackboardPane({
  act,
  activeCardId,
  activeChainStepId,
  playing = false,
  generating = false,
  companionSlot,
  onJumpPage,
  className,
}: BlackboardPaneProps) {
  const tr = useAudiobookText();

  return (
    <section
      aria-label={tr("audiobook.blackboard", "论证黑板")}
      data-audiobook="blackboard"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border-soft bg-muted-faint p-4",
        className,
      )}
    >
      <div
        data-audiobook="podium"
        className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-card px-3.5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {companionSlot ? (
            <div className="shrink-0">{companionSlot}</div>
          ) : (
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-accent-line",
                playing && "animate-pulse",
              )}
            >
              <IconHeadphones size={16} />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-ui font-medium text-foreground">
              <span className="inline-flex shrink-0 text-accent-line">
                <IconSparkle size={14} />
              </span>
              <span className="truncate">
                {playing
                  ? tr("audiobook.narrating", "Lumen 正在讲解这一幕")
                  : tr("audiobook.podiumReady", "Lumen 讲书台")}
              </span>
            </div>
            {act?.subtitle && (
              <div className="truncate text-caption text-muted-foreground">
                {act.subtitle}
              </div>
            )}
          </div>
        </div>
        {act?.pageRange && (
          <span className="shrink-0 text-meta font-medium text-faint-foreground">
            p.{act.pageRange[0]}–{act.pageRange[1]}
          </span>
        )}
      </div>

      {!act || act.cards.length === 0 ? (
        <div className="rounded-2xl border border-border-subtle bg-card p-5 text-center text-ui text-muted-foreground">
          {generating
            ? tr("audiobook.preparingBlackboard", "正在整理本幕论证黑板…")
            : tr("audiobook.emptyBlackboard", "本幕暂无结构化黑板卡片")}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {act.cards.map((card) =>
            renderCard(card, {
              activeCardId,
              activeChainStepId,
              onJumpPage,
              thesisEyebrow: tr("audiobook.card.thesis", "核心论点"),
              chainEyebrow: tr("audiobook.card.chain", "因果链条"),
              evidenceEyebrow: tr("audiobook.card.evidence", "书中证据"),
            }),
          )}
        </div>
      )}
    </section>
  );
}
