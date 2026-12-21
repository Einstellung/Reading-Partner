import {
  PIXEL_RATIO_MAX, PRECHECK_BUDGET_MS, PRECHECK_THEMES, PRECHECK_WIDTHS,
  type Precheck, type PrecheckResult, type VisualColors, type VisualTheme, type VisualViewport,
} from "../contract";
import { VisualSlotUnavailable } from "../frame/budget";
import { buildFrameDocument } from "../frame/document";
import { checkMeasures, planProbe } from "./probe";
import { decodeSnapshot, FrameFault, openPrecheckFrame } from "./session";

/** A lease reserves one live iframe and, when requested, the WebGL slot. The
 * caller holds it through frame removal. Acquirers must drop canceled waiters;
 * if they grant a late lease, precheck releases it without creating a frame. */
export type AcquirePrecheckSlot = (request: { webgl: boolean; signal: AbortSignal }) => Promise<() => void>;

export interface LivePrecheckOptions {
  buildFrameDocument?: typeof buildFrameDocument;
  /** Pass the chat's live slot allocator when precheck and chat share a page. */
  acquireSlot?: AcquirePrecheckSlot;
  document?: Document;
  budgetMs?: number;
}

// A standalone host may run precheck before the app stylesheet is present.
const fallback: Record<VisualTheme, VisualColors> = {
  light: { bg: "white", fg: "black", muted: "dimgray", line: "lightgray", accent: "teal" },
  dark: { bg: "black", fg: "white", muted: "silver", line: "dimgray", accent: "lightseagreen" },
};

function measureColors(doc: Document, theme: VisualTheme): VisualColors {
  const win = doc.defaultView;
  if (!win || !doc.body) return fallback[theme];
  const sample = doc.createElement("div");
  sample.hidden = true;
  sample.dataset.readerPaper = theme;
  doc.body.append(sample);
  try {
    const style = win.getComputedStyle(sample);
    return {
      bg: style.getPropertyValue("--background").trim() || fallback[theme].bg,
      fg: style.getPropertyValue("--foreground").trim() || fallback[theme].fg,
      muted: style.getPropertyValue("--muted-foreground").trim() || fallback[theme].muted,
      line: style.getPropertyValue("--border").trim() || fallback[theme].line,
      accent: style.getPropertyValue("--accent-line").trim() || fallback[theme].accent,
    };
  } finally {
    sample.remove();
  }
}

function viewports(doc: Document): VisualViewport[] {
  const win = doc.defaultView;
  const pixelRatio = Math.min(PIXEL_RATIO_MAX, Math.max(1, win?.devicePixelRatio || 1));
  const reducedMotion = win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const themes = PRECHECK_THEMES.map((theme) => ({ theme, colors: measureColors(doc, theme) }));
  return [...PRECHECK_WIDTHS].reverse().flatMap((width) => {
    const height = Math.min(480, Math.max(240, Math.round(width * 10 / 16)));
    return themes.map(({ theme, colors }) => ({ width, height, theme, colors, pixelRatio, reducedMotion }));
  });
}

let defaultSlotHeld = false;
const defaultSlotQueue = new Set<() => void>();
let sessionSequence = 0;

// Standalone runs use a single lease when no page allocator is supplied.
const acquireDefaultSlot: AcquirePrecheckSlot = ({ signal }) => new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const cancel = () => {
    defaultSlotQueue.delete(grant);
    reject(signal.reason);
  };
  const grant = () => {
    defaultSlotQueue.delete(grant);
    signal.removeEventListener("abort", cancel);
    defaultSlotHeld = true;
    let released = false;
    resolve(() => {
      if (released) return;
      released = true;
      defaultSlotHeld = false;
      defaultSlotQueue.values().next().value?.();
    });
  };
  if (defaultSlotHeld) {
    defaultSlotQueue.add(grant);
    signal.addEventListener("abort", cancel, { once: true });
  } else {
    grant();
  }
});

function acquireWithinBudget(acquireSlot: AcquirePrecheckSlot, request: Parameters<AcquirePrecheckSlot>[0]): Promise<() => void> {
  const { signal } = request;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    void Promise.resolve().then(() => acquireSlot(request)).then((release) => {
      if (signal.aborted) {
        release();
      } else {
        resolve(release);
      }
    }).catch(reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Run four attached frames sequentially under one deadline, including waits
 * for a slot. External cancellation rejects with AbortError. Other failures
 * return actionable diagnostics. Each iframe has its own message session. */
export function livePrecheck(options: LivePrecheckOptions = {}): Precheck {
  const buildDocument = options.buildFrameDocument ?? buildFrameDocument;
  const acquireSlot = options.acquireSlot ?? acquireDefaultSlot;
  const budgetMs = options.budgetMs ?? PRECHECK_BUDGET_MS;

  return async (spec, { signal: external } = {}) => {
    const doc = options.document ?? globalThis.document;
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = new Error(`Visual precheck exceeded its ${budgetMs} ms budget.`);
    const deadline = performance.now() + budgetMs;
    const abort = () => controller.abort(new DOMException("Visual precheck was canceled.", "AbortError"));
    if (external?.aborted) abort();
    external?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(timeout), budgetMs);
    const checkBudget = () => {
      if (performance.now() >= deadline) controller.abort(timeout);
      signal.throwIfAborted();
    };
    let current: { width: number; theme: VisualTheme } = { width: PRECHECK_WIDTHS[1], theme: "light" };
    let at = "waiting for a live frame slot";
    const result: PrecheckResult = { ok: false, issues: [] };

    try {
      checkBudget();
      if (!doc) throw new Error("Visual precheck requires a browser document.");
      const release = await acquireWithinBudget(acquireSlot, { webgl: spec.libraries.includes("three"), signal });
      try {
        for (const viewport of viewports(doc)) {
          current = { width: viewport.width, theme: viewport.theme };
          checkBudget();
          at = "mount";
          const session = `precheck-${++sessionSequence}`;
          const srcdoc = buildDocument(spec, viewport, session);
          checkBudget();
          const frame = openPrecheckFrame(doc, srcdoc, spec, viewport, session, signal);
          try {
            const ready = await frame.ready();
            checkBudget();
            if (!result.snapshot && viewport.width === PRECHECK_WIDTHS[1] && viewport.theme === "light") {
              at = "initial capture";
              result.snapshot = decodeSnapshot(await frame.capture());
              checkBudget();
            }
            at = "probe";
            const plan = planProbe(ready.probe);
            const { measures } = await frame.probe(plan.actions);
            checkBudget();
            const labels = plan.actions.flatMap((action) => action.kind === "measure" ? [action.label] : []);
            if (measures.length !== labels.length || !measures.every((measure, index) => measure.label === labels[index])) {
              throw new Error("The visual frame did not return the requested precheck samples in order.");
            }
            result.issues.push(...checkMeasures(viewport, measures, plan.changes));
          } finally {
            await frame.close();
          }
        }
      } finally {
        release();
      }
      checkBudget();
      result.ok = result.issues.length === 0;
    } catch (error) {
      if (signal.aborted && signal.reason !== timeout) throw signal.reason;
      const cause = signal.aborted ? signal.reason : error;
      result.issues.push({
        code: cause === timeout ? "timeout"
          : cause instanceof VisualSlotUnavailable ? "host-unavailable"
          : cause instanceof FrameFault ? cause.code : "runtime-error",
        message: cause instanceof Error ? cause.message : String(cause),
        line: cause instanceof FrameFault ? cause.line : undefined,
        viewport: current,
        at,
      });
    } finally {
      clearTimeout(timer);
      external?.removeEventListener("abort", abort);
    }
    return result;
  };
}
