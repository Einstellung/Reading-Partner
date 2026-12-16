import {
  PIXEL_RATIO_MAX,
  VISUAL_LIBRARIES,
  VISUAL_STEPS_MAX,
  type FrameToHost,
  type HostToFrame,
  type VisualGuidedStep,
  type VisualParamValue,
  type VisualSemanticState,
} from "../contract";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function progress(value: unknown): boolean {
  return finite(value) && value >= 0 && value <= 1;
}

function boundedString(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === "string" && value.length <= max && (allowEmpty || value.trim() !== "");
}

function paramValue(value: unknown): value is VisualParamValue {
  return value === null || typeof value === "boolean" || finite(value) || boundedString(value, 200, true);
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

/** Normalize an untrusted state object so it always satisfies the frame protocol. */
export function sanitizeSemanticState(raw: unknown): VisualSemanticState {
  if (!object(raw)) return {};
  const out: VisualSemanticState = {};
  const stepId = cleanText(raw.stepId, 128);
  if (stepId !== undefined) out.stepId = stepId;
  const selectedObject = cleanText(raw.selectedObject, 200);
  if (selectedObject !== undefined) out.selectedObject = selectedObject;
  const observation = cleanText(raw.observation, 600);
  if (observation !== undefined) out.observation = observation;
  const highlight = cleanText(raw.highlight, 200);
  if (highlight !== undefined) out.highlight = highlight;
  if (finite(raw.progress)) out.progress = Math.min(1, Math.max(0, raw.progress));
  if (object(raw.params)) {
    const params: Record<string, VisualParamValue> = {};
    let count = 0;
    for (const [key, value] of Object.entries(raw.params)) {
      if (count >= 32) break;
      const cleanKey = key.trim().slice(0, 64);
      if (!cleanKey) continue;
      if (value === null || typeof value === "boolean") {
        params[cleanKey] = value;
        count++;
      } else if (finite(value)) {
        params[cleanKey] = value;
        count++;
      } else if (typeof value === "string") {
        params[cleanKey] = value.slice(0, 200);
        count++;
      }
    }
    if (count > 0) out.params = params;
  }
  return out;
}

export function mergeSemanticState(
  previous: VisualSemanticState | undefined,
  patch: VisualSemanticState,
): VisualSemanticState {
  const clean = sanitizeSemanticState(patch);
  if (!previous) return clean;
  const mergedParams = previous.params || clean.params
    ? { ...(previous.params ?? {}), ...(clean.params ?? {}) }
    : undefined;
  return {
    ...previous,
    ...clean,
    ...(mergedParams ? { params: mergedParams } : {}),
  };
}

export function isSemanticStateEmpty(state: VisualSemanticState | undefined): boolean {
  if (!state) return true;
  return state.stepId === undefined &&
    state.selectedObject === undefined &&
    state.observation === undefined &&
    state.highlight === undefined &&
    state.progress === undefined &&
    (!state.params || Object.keys(state.params).length === 0);
}

export function isVisualSemanticState(value: unknown): value is VisualSemanticState {
  if (!object(value)) return false;
  if (value.stepId !== undefined && !boundedString(value.stepId, 128, true)) return false;
  if (value.selectedObject !== undefined && !boundedString(value.selectedObject, 200, true)) return false;
  if (value.observation !== undefined && !boundedString(value.observation, 600, true)) return false;
  if (value.highlight !== undefined && !boundedString(value.highlight, 200, true)) return false;
  if (value.progress !== undefined && !progress(value.progress)) return false;
  if (value.params !== undefined) {
    if (!object(value.params)) return false;
    const entries = Object.entries(value.params);
    if (entries.length > 32) return false;
    for (const [key, item] of entries) {
      if (!boundedString(key, 64) || !paramValue(item)) return false;
    }
  }
  return true;
}

export function isVisualGuidedStep(value: unknown): value is VisualGuidedStep {
  if (!object(value)) return false;
  if (!boundedString(value.id, 128)) return false;
  if (value.title !== undefined && !boundedString(value.title, 160)) return false;
  if (!boundedString(value.narration, 1000)) return false;
  if (!boundedString(value.takeaway, 500)) return false;
  if (value.seek !== undefined && !progress(value.seek)) return false;
  if (value.highlight !== undefined && !boundedString(value.highlight, 200)) return false;
  if (value.state !== undefined && !isVisualSemanticState(value.state)) return false;
  return true;
}

export function isVisualGuidedSteps(value: unknown): value is VisualGuidedStep[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > VISUAL_STEPS_MAX) return false;
  const ids = new Set<string>();
  for (const step of value) {
    if (!isVisualGuidedStep(step) || ids.has(step.id)) return false;
    ids.add(step.id);
  }
  return true;
}

function viewport(value: unknown): boolean {
  return object(value) && finite(value.width) && value.width >= 0 && finite(value.height) && value.height >= 0 &&
    finite(value.pixelRatio) && value.pixelRatio > 0 && value.pixelRatio <= PIXEL_RATIO_MAX &&
    (value.theme === "light" || value.theme === "dark") && typeof value.reducedMotion === "boolean" &&
    object(value.colors) && typeof value.colors.bg === "string" && typeof value.colors.fg === "string" &&
    typeof value.colors.muted === "string" && typeof value.colors.line === "string" && typeof value.colors.accent === "string";
}

function action(value: unknown): boolean {
  if (!object(value)) return false;
  switch (value.kind) {
    case "seek": return progress(value.t);
    case "wait": return finite(value.ms) && value.ms >= 0;
    case "measure": return typeof value.label === "string";
    case "click": return typeof value.selector === "string";
    case "input": return typeof value.selector === "string" && (finite(value.value) || typeof value.value === "string");
    default: return false;
  }
}

export function isHostMessage(value: unknown, session: string): value is HostToFrame {
  if (!object(value) || value.session !== session) return false;
  switch (value.type) {
    case "init": return viewport(value.viewport) && object(value.spec) && typeof value.spec.code === "string" &&
      typeof value.spec.caption === "string" && typeof value.spec.summary === "string" &&
      Array.isArray(value.spec.libraries) && value.spec.libraries.every((name) => VISUAL_LIBRARIES.includes(name)) &&
      (value.spec.steps === undefined || isVisualGuidedSteps(value.spec.steps)) &&
      (value.initialState === undefined || isVisualSemanticState(value.initialState));
    case "viewport": return viewport(value.viewport);
    case "seek": return progress(value.t);
    case "state": return isVisualSemanticState(value.state);
    case "probe": return Array.isArray(value.actions) && value.actions.every(action);
    case "capture":
    case "dispose": return true;
    default: return false;
  }
}

function sourceLine(value: unknown): boolean {
  return value === undefined || (finite(value) && Number.isSafeInteger(value) && value > 0);
}

function inventory(value: unknown): boolean {
  if (!object(value) || typeof value.seek !== "boolean") return false;
  if (value.steps !== undefined && (!Array.isArray(value.steps) || !value.steps.every(progress))) return false;
  return value.controls === undefined || (Array.isArray(value.controls) && value.controls.every((control) =>
    object(control) && typeof control.selector === "string" && control.selector.length > 0 &&
    (control.click === true || (Array.isArray(control.values) && control.values.every((value) =>
      typeof value === "string" || finite(value))))));
}

function measurement(value: unknown): boolean {
  return object(value) && typeof value.label === "string" && typeof value.painted === "boolean" &&
    finite(value.nonFinite) && Number.isSafeInteger(value.nonFinite) && value.nonFinite >= 0 && typeof value.fingerprint === "string" &&
    Array.isArray(value.items) && value.items.every((item) => object(item) && typeof item.id === "string" &&
      (item.kind === "text" || item.kind === "mark" || item.kind === "control") && object(item.rect) &&
      [item.rect.x, item.rect.y, item.rect.width, item.rect.height].every((coordinate) => typeof coordinate === "number") &&
      (item.fontSize === undefined || typeof item.fontSize === "number") && sourceLine(item.line) &&
      (item.allowOverlap === undefined || typeof item.allowOverlap === "boolean"));
}

export function isFrameMessage(value: unknown, session: string): value is FrameToHost {
  if (!object(value) || value.session !== session) return false;
  switch (value.type) {
    case "ready": return (value.height === undefined || (finite(value.height) && value.height >= 0)) &&
      (value.probe === undefined || inventory(value.probe)) &&
      (value.state === undefined || isVisualSemanticState(value.state));
    case "state": return isVisualSemanticState(value.state) && (value.source === "user" || value.source === "program");
    case "error": return typeof value.message === "string" &&
      sourceLine(value.line) && (value.code === undefined || value.code === "mount-missing");
    case "captured": return typeof value.png === "string" && value.png.startsWith("data:image/png;base64,") &&
      finite(value.width) && Number.isSafeInteger(value.width) && value.width > 0 &&
      finite(value.height) && Number.isSafeInteger(value.height) && value.height > 0;
    case "measured": return Array.isArray(value.measures) && value.measures.every(measurement);
    case "disposed": return true;
    default: return false;
  }
}
