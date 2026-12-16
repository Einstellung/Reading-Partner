import { registerVisualStateContextFormatter } from "../../ai/turn-view/turn-rows";
import type {
  VisualGuidedStep,
  VisualParamValue,
  VisualSemanticState,
  VisualStateSource,
} from "../contract";
import { isSemanticStateEmpty, mergeSemanticState, sanitizeSemanticState } from "./protocol";

export { isSemanticStateEmpty, mergeSemanticState, sanitizeSemanticState };

export interface VisualStepContext {
  id: string;
  title?: string;
  index: number;
  total: number;
  takeaway?: string;
  highlight?: string;
}

export interface VisualLiveRecord {
  visualId: string;
  caption?: string;
  summary?: string;
  state: VisualSemanticState;
  step?: VisualStepContext;
  source: VisualStateSource;
  updatedAt: number;
}

export interface VisualStateLookup {
  get(visualId: string): VisualLiveRecord | undefined;
}

type StateListener = (record: VisualLiveRecord | undefined) => void;

export function stepContextFrom(
  steps: readonly VisualGuidedStep[] | undefined,
  stepId: string | undefined,
): VisualStepContext | undefined {
  if (!steps?.length || !stepId) return undefined;
  const index = steps.findIndex((step) => step.id === stepId);
  if (index < 0) return undefined;
  const step = steps[index];
  return {
    id: step.id,
    ...(step.title ? { title: step.title } : {}),
    index,
    total: steps.length,
    takeaway: step.takeaway,
    ...(step.highlight ? { highlight: step.highlight } : {}),
  };
}

export function createVisualStateStore(now: () => number = () => Date.now()) {
  const records = new Map<string, VisualLiveRecord>();
  const listeners = new Map<string, Set<StateListener>>();
  const anyListeners = new Set<() => void>();

  function notify(visualId: string) {
    const record = records.get(visualId);
    const set = listeners.get(visualId);
    if (set) {
      for (const fn of [...set]) fn(record);
    }
    for (const fn of [...anyListeners]) fn();
  }

  return {
    get(visualId: string): VisualLiveRecord | undefined {
      return records.get(visualId);
    },

    patch(
      visualId: string,
      patch: VisualSemanticState,
      meta: {
        source?: VisualStateSource;
        caption?: string;
        summary?: string;
        step?: VisualStepContext;
        replace?: boolean;
      } = {},
    ): VisualLiveRecord {
      const previous = records.get(visualId);
      const nextState = meta.replace
        ? sanitizeSemanticState(patch)
        : mergeSemanticState(previous?.state, patch);
      const step = meta.step !== undefined
        ? meta.step
        : (!nextState.stepId || nextState.stepId === previous?.step?.id)
          ? previous?.step
          : undefined;
      const next: VisualLiveRecord = {
        visualId,
        caption: meta.caption ?? previous?.caption,
        summary: meta.summary ?? previous?.summary,
        state: nextState,
        step,
        source: meta.source ?? previous?.source ?? "program",
        updatedAt: now(),
      };
      records.set(visualId, next);
      notify(visualId);
      return next;
    },

    getLatest(visualIds?: readonly string[]): VisualLiveRecord | undefined {
      let latest: VisualLiveRecord | undefined;
      const filter = visualIds ? new Set(visualIds) : null;
      for (const record of records.values()) {
        if (filter && !filter.has(record.visualId)) continue;
        if (!latest || record.updatedAt >= latest.updatedAt) latest = record;
      }
      return latest;
    },

    subscribe(visualId: string, listener: StateListener): () => void {
      let set = listeners.get(visualId);
      if (!set) {
        set = new Set();
        listeners.set(visualId, set);
      }
      set.add(listener);
      return () => {
        set?.delete(listener);
        if (set?.size === 0) listeners.delete(visualId);
      };
    },

    subscribeAny(listener: () => void): () => void {
      anyListeners.add(listener);
      return () => { anyListeners.delete(listener); };
    },

    clear(visualId?: string): void {
      if (visualId !== undefined) {
        if (records.delete(visualId)) notify(visualId);
        return;
      }
      const ids = [...records.keys()];
      records.clear();
      for (const id of ids) notify(id);
    },
  };
}

export type VisualStateStore = ReturnType<typeof createVisualStateStore>;

/** Session-scoped live state store shared across visual frames and chat follow-ups. */
export const visualStateStore = createVisualStateStore();

/** Create a history formatter bound to a specific VisualStateStore. */
export function createVisualStateContextFormatter(store: VisualStateLookup = visualStateStore) {
  return (visualId: string): string | null => {
    const live = store.get(visualId);
    if (!live) return null;
    const text = formatVisualStateForContext(live);
    return text || null;
  };
}

registerVisualStateContextFormatter(createVisualStateContextFormatter(visualStateStore));

function formatParamValue(value: VisualParamValue): string {
  if (value === null) return "null";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
  return String(value);
}

/** Format a visual's live state for the model's follow-up context. */
export function formatVisualStateForContext(record: VisualLiveRecord): string {
  const { state, step } = record;
  if (isSemanticStateEmpty(state) && !step) return "";
  const lines: string[] = ["[Current visual state]"];
  if (step) {
    const label = step.title ? `${step.id} (${step.title})` : step.id;
    lines.push(`Step: ${label} [${step.index + 1}/${step.total}]`);
  } else if (state.stepId) {
    lines.push(`Step: ${state.stepId}`);
  }
  const highlight = state.highlight ?? step?.highlight;
  if (highlight) lines.push(`Highlight: ${highlight}`);
  if (state.selectedObject) lines.push(`Selected: ${state.selectedObject}`);
  if (state.params && Object.keys(state.params).length > 0) {
    const formatted = Object.entries(state.params)
      .map(([key, value]) => `${key}=${formatParamValue(value)}`)
      .join(", ");
    lines.push(`Parameters: ${formatted}`);
  }
  if (state.progress !== undefined) {
    lines.push(`Progress: ${Math.round(state.progress * 100)}%`);
  }
  if (state.observation) {
    lines.push(`Observation: ${state.observation}`);
  } else if (step?.takeaway) {
    lines.push(`Takeaway: ${step.takeaway}`);
  }
  return lines.length > 1 ? lines.join("\n") : "";
}

/** Build a grounded follow-up question referencing the reader's exact current step/state. */
export function buildVisualStepQuestion(
  caption: string,
  record?: VisualLiveRecord,
  step?: VisualGuidedStep,
): string {
  const stepLabel = step?.title || record?.step?.title || step?.id || record?.state.stepId;
  const observation = record?.state.observation || step?.takeaway;
  const params = record?.state.params && Object.keys(record.state.params).length > 0
    ? Object.entries(record.state.params)
      .slice(0, 4)
      .map(([k, v]) => `${k}=${formatParamValue(v)}`)
      .join("，")
    : "";
  const parts = [
    stepLabel ? `我在看「${caption || "这张图"}」的「${stepLabel}」这一步` : `我在看「${caption || "这张图"}」当前这个画面`,
    params ? `（当前参数：${params}）` : "",
    observation ? `，画面显示「${observation}」` : "",
    "。能针对这一步再帮我解释一下原因吗？",
  ];
  return parts.join("");
}
