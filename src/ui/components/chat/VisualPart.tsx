import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../i18n";
import type { VisualBody, VisualSemanticState } from "../../../visuals/contract";
import {
  watchLiveVisual,
  type LiveVisualHandle,
  type LiveVisualStatus,
} from "../../../visuals/frame/host";
import { visualSupported, watchVisualSnapshot } from "../../../visuals/frame/snapshot";
import {
  buildVisualStepQuestion,
  stepContextFrom,
  visualStateStore,
  type VisualLiveRecord,
} from "../../../visuals/frame/state-store";
import {
  createGuidedWalkthrough,
  type GuidedSpeechDriver,
  type GuidedWalkthroughController,
  type GuidedWalkthroughSnapshot,
} from "../../../visuals/guided/walkthrough";

export interface VisualPartProps {
  body: VisualBody;
  onAskStep?: (question: string) => void;
  speechDriver?: GuidedSpeechDriver;
}

function formatLiveParams(state: VisualSemanticState | undefined): string {
  if (!state?.params) return "";
  const entries = Object.entries(state.params).slice(0, 4);
  if (entries.length === 0) return "";
  return entries
    .map(([key, value]) => {
      if (value === null) return `${key}=null`;
      if (typeof value === "number") return `${key}=${Number.isInteger(value) ? value : Number(value.toFixed(2))}`;
      return `${key}=${value}`;
    })
    .join(" · ");
}

function VisualCard({ body, onAskStep, speechDriver }: VisualPartProps) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<LiveVisualHandle>();
  const walkthrough = useRef<GuidedWalkthroughController>();
  const [status, setStatus] = useState<LiveVisualStatus>("placeholder");
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [liveRecord, setLiveRecord] = useState<VisualLiveRecord | undefined>(() =>
    visualStateStore.get(body.id),
  );
  const [askNote, setAskNote] = useState<string | null>(null);
  const { caption, summary, steps } = body.spec;
  const hasSteps = Boolean(steps && steps.length > 0);
  const supported = visualSupported(body) && typeof IntersectionObserver !== "undefined" && typeof ResizeObserver !== "undefined";
  const hash = body.snapshot?.hash;

  const initialWalkthrough = useMemo<GuidedWalkthroughSnapshot | null>(() => {
    if (!steps?.length) return null;
    const savedStepId = visualStateStore.get(body.id)?.state.stepId;
    const idx = savedStepId ? Math.max(0, steps.findIndex((s) => s.id === savedStepId)) : 0;
    return {
      status: "idle",
      stepIndex: idx,
      currentStep: steps[idx] ?? null,
      totalSteps: steps.length,
      speechMode: speechDriver?.mode ?? "captions",
      pauseReason: null,
    };
  }, [body.id, steps, speechDriver]);

  const [guide, setGuide] = useState<GuidedWalkthroughSnapshot | null>(initialWalkthrough);

  useEffect(() => {
    setLiveRecord(visualStateStore.get(body.id));
    return visualStateStore.subscribe(body.id, (record) => setLiveRecord(record));
  }, [body.id]);

  useEffect(() => {
    if (!steps?.length) {
      walkthrough.current = undefined;
      setGuide(null);
      return;
    }
    const controller = createGuidedWalkthrough({
      steps,
      initialStepId: visualStateStore.get(body.id)?.state.stepId,
      speechDriver,
      onApplyStep: (step, _index, targetState) => {
        setAskNote(null);
        live.current?.activate();
        live.current?.setState(targetState);
        if (!live.current) {
          visualStateStore.patch(body.id, targetState, {
            source: "program",
            caption,
            summary,
            step: stepContextFrom(steps, step.id),
          });
        }
      },
    });
    walkthrough.current = controller;
    setGuide(controller.getSnapshot());
    const unsub = controller.subscribe(() => setGuide(controller.getSnapshot()));
    return () => {
      unsub();
      walkthrough.current = undefined;
      void controller.dispose();
    };
  }, [body.id, steps, caption, summary, speechDriver]);

  useLayoutEffect(() => {
    if (!supported || !box.current) return;
    const watch = watchLiveVisual(box.current, body.spec, {
      id: body.id,
      onStatus: setStatus,
      onState: (next, source) => {
        if (source === "user") {
          setAskNote(null);
          walkthrough.current?.notifyUserInteraction(next);
        }
      },
    });
    live.current = watch;
    return () => {
      watch.dispose();
      live.current = undefined;
    };
    // A stored visual ID identifies one immutable spec.
  }, [body.id, supported]);

  useEffect(() => {
    setSnapshot(null);
    if (hash) return watchVisualSnapshot(hash, setSnapshot);
  }, [hash]);

  function handleAskStep() {
    const active = walkthrough.current?.askCurrentStep();
    const record = visualStateStore.get(body.id);
    const question = buildVisualStepQuestion(caption, record, active?.step ?? undefined);
    if (onAskStep) {
      onAskStep(question);
      return;
    }
    setAskNote(question);
  }

  const action = status === "failed" ? "Try again" : "Open interactive visual";
  const activeStep = guide?.currentStep ?? null;
  const playLabel = guide?.status === "playing"
    ? t("chat.visual.pause")
    : guide?.status === "finished"
      ? t("chat.visual.replay")
      : guide?.status === "paused"
        ? t("chat.visual.resume")
        : t("chat.visual.walkthrough");
  const paramsSummary = formatLiveParams(liveRecord?.state);

  return (
    <figure className="m-0 flex w-full min-w-0 flex-col gap-2" data-visual={body.id}>
      <div className="relative aspect-[16/10] min-h-[240px] max-h-[480px] w-full overflow-hidden rounded-[14px] bg-background outline outline-1 -outline-offset-1 outline-border-soft">
        <div ref={box} className="absolute inset-0" />
        {status !== "ready" && (
          <div className="absolute inset-0 grid place-items-center" aria-busy={status === "loading"}>
            {snapshot && <img className="absolute inset-0 size-full object-contain" src={snapshot} alt="" draggable={false}
              onError={() => setSnapshot(null)} />}
            <div className={snapshot
              ? "absolute inset-x-0 bottom-0 flex justify-center p-3"
              : "relative flex max-w-lg flex-col items-center gap-3 px-6 text-center"}>
              {!snapshot && <p className="text-sm leading-relaxed text-muted-foreground">{summary || caption}</p>}
              {status === "failed" && <span className="sr-only" role="status">The visual could not load.</span>}
              {supported && status !== "loading" && (
                <button type="button" className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground can-hover:hover:bg-muted"
                  onClick={() => live.current?.activate()}>
                  {action}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {hasSteps && guide && activeStep && (
        <div
          className="flex flex-col gap-2 rounded-xl border border-border-soft bg-card p-3 text-sm text-card-foreground"
          data-visual-walkthrough={body.id}
          data-walkthrough-status={guide.status}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="min-h-11 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground can-hover:hover:bg-muted"
                onClick={() => void walkthrough.current?.toggle()}
              >
                {playLabel}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border bg-background px-2.5 text-sm text-foreground disabled:opacity-40 can-hover:hover:bg-muted"
                disabled={guide.stepIndex <= 0}
                onClick={() => void walkthrough.current?.prev()}
              >
                {t("chat.visual.prev")}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border bg-background px-2.5 text-sm text-foreground disabled:opacity-40 can-hover:hover:bg-muted"
                disabled={guide.stepIndex >= guide.totalSteps - 1}
                onClick={() => void walkthrough.current?.next()}
              >
                {t("chat.visual.next")}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border bg-background px-2.5 text-sm text-foreground can-hover:hover:bg-muted"
                onClick={handleAskStep}
              >
                {t("chat.visual.askStep")}
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{guide.stepIndex + 1} / {guide.totalSteps}</span>
              <span>{guide.speechMode === "voice" ? t("chat.visual.voiceMode") : t("chat.visual.captionMode")}</span>
              {guide.pauseReason === "user-interaction" && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">{t("chat.visual.pausedExplore")}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("chat.visual.stepsLabel")}>
            {steps!.map((step, index) => {
              const selected = index === guide.stepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={selected
                    ? "min-h-9 rounded-md border border-foreground bg-muted px-2.5 text-xs font-medium text-foreground"
                    : "min-h-9 rounded-md border border-border-soft bg-background px-2.5 text-xs text-muted-foreground can-hover:hover:bg-muted"}
                  onClick={() => void walkthrough.current?.goTo(index)}
                >
                  {index + 1}. {step.title || step.id}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1 rounded-lg bg-muted p-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {activeStep.title && <span className="font-medium text-foreground">{activeStep.title}</span>}
              {(liveRecord?.state.highlight ?? activeStep.highlight) && (
                <span>{t("chat.visual.focus", { value: liveRecord?.state.highlight ?? activeStep.highlight ?? "" })}</span>
              )}
              {paramsSummary && <span>{paramsSummary}</span>}
            </div>
            <p className="m-0 text-sm leading-relaxed text-foreground">{activeStep.narration}</p>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {t("chat.visual.observation", { value: liveRecord?.state.observation || activeStep.takeaway || "" })}
            </p>
          </div>

          {askNote && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-soft bg-background px-2.5 py-2 text-xs text-muted-foreground">
              <span>{t("chat.visual.askStepLocked", { question: askNote })}</span>
              <button
                type="button"
                className="min-h-8 rounded border border-border px-2 text-foreground can-hover:hover:bg-muted"
                onClick={() => setAskNote(null)}
              >
                {t("chat.visual.dismiss")}
              </button>
            </div>
          )}
        </div>
      )}

      {!hasSteps && liveRecord && (liveRecord.state.observation || paramsSummary) && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-soft bg-card px-3 py-1.5 text-xs text-muted-foreground"
          data-visual-live-state={body.id}
        >
          <span>{liveRecord.state.observation || paramsSummary}</span>
          <button
            type="button"
            className="min-h-9 rounded border border-border bg-background px-2 text-xs text-foreground can-hover:hover:bg-muted"
            onClick={handleAskStep}
          >
            {t("chat.visual.askFrame")}
          </button>
        </div>
      )}

      {!hasSteps && askNote && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-soft bg-background px-2.5 py-2 text-xs text-muted-foreground">
          <span>{t("chat.visual.askFrameLocked", { question: askNote })}</span>
          <button
            type="button"
            className="min-h-8 rounded border border-border px-2 text-foreground can-hover:hover:bg-muted"
            onClick={() => setAskNote(null)}
          >
            {t("chat.visual.dismiss")}
          </button>
        </div>
      )}

      {(caption || body.sources.length > 0) && (
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {caption && <span>{caption}</span>}
          {body.sources.length > 0 && (
            <span className="text-xs">Source{body.sources.length > 1 ? "s" : ""} · {body.sources.map(({ label }) => label).join(" · ")}</span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

export default function VisualPart({ body, onAskStep, speechDriver }: VisualPartProps) {
  return <VisualCard key={body.id} body={body} onAskStep={onAskStep} speechDriver={speechDriver} />;
}
