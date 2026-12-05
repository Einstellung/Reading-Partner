import { PIXEL_RATIO_MAX, VISUAL_LIBRARIES, type FrameToHost, type HostToFrame } from "../contract";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function progress(value: unknown): boolean {
  return finite(value) && value >= 0 && value <= 1;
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
      Array.isArray(value.spec.libraries) && value.spec.libraries.every((name) => VISUAL_LIBRARIES.includes(name));
    case "viewport": return viewport(value.viewport);
    case "seek": return progress(value.t);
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
      (value.probe === undefined || inventory(value.probe));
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
