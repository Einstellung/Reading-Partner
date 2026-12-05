import type { FrameToHost, HostToFrame, PrecheckResult, VisualSpec, VisualViewport } from "../contract";
import type { MeasuredFrame, ProbeInventory } from "./probe";

type Ready = Extract<FrameToHost, { type: "ready" }> & { probe?: ProbeInventory };
type Measured = Extract<FrameToHost, { type: "measured" }> & { measures: MeasuredFrame[] };
type FrameError = Extract<FrameToHost, { type: "error" }> & { code?: string };
type Reply = Exclude<FrameToHost, { type: "ready" | "measured" | "error" }> | Ready | Measured | FrameError;
type ReplyOf<T> = Extract<Reply, { type: T }>;
type Command = Exclude<HostToFrame, { type: "viewport" | "seek" }>;
type Request =
  | { type: "init"; spec: VisualSpec; viewport: VisualViewport }
  | { type: "capture" }
  | { type: "probe"; actions: Extract<Command, { type: "probe" }>["actions"] }
  | { type: "dispose" };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sourceLine(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value > 0);
}

function isMeasured(value: unknown): boolean {
  if (!record(value) || typeof value.label !== "string" || typeof value.painted !== "boolean" ||
      typeof value.nonFinite !== "number" || !Number.isSafeInteger(value.nonFinite) || value.nonFinite < 0 ||
      typeof value.fingerprint !== "string" || !Array.isArray(value.items)) return false;
  return value.items.every((item: unknown) => record(item) && typeof item.id === "string" &&
    (item.kind === "text" || item.kind === "mark" || item.kind === "control") && record(item.rect) &&
    [item.rect.x, item.rect.y, item.rect.width, item.rect.height].every((coordinate) => typeof coordinate === "number") &&
    (item.fontSize === undefined || typeof item.fontSize === "number") && sourceLine(item.line) &&
    (item.allowOverlap === undefined || typeof item.allowOverlap === "boolean"));
}

function isInventory(value: unknown): boolean {
  if (!record(value) || typeof value.seek !== "boolean") return false;
  if (value.steps !== undefined && (!Array.isArray(value.steps) ||
      !value.steps.every((time: unknown) => typeof time === "number" && time >= 0 && time <= 1))) return false;
  return value.controls === undefined || (Array.isArray(value.controls) && value.controls.every((control: unknown) =>
    record(control) && typeof control.selector === "string" && control.selector.length > 0 &&
    (control.click === true || (Array.isArray(control.values) && control.values.every((value: unknown) =>
      typeof value === "string" || (typeof value === "number" && Number.isFinite(value)))))));
}

function isReply(value: unknown, session: string): value is Reply {
  if (!record(value) || value.session !== session) return false;
  switch (value.type) {
    case "ready":
      return (value.height === undefined || (typeof value.height === "number" && Number.isFinite(value.height))) &&
        (value.probe === undefined || isInventory(value.probe));
    case "error":
      return typeof value.message === "string" && sourceLine(value.line) && (value.code === undefined || typeof value.code === "string");
    case "measured":
      return Array.isArray(value.measures) && value.measures.every(isMeasured);
    case "captured":
      return typeof value.png === "string" && [value.width, value.height].every((size) =>
        typeof size === "number" && Number.isSafeInteger(size) && size > 0);
    case "disposed":
      return true;
    default:
      return false;
  }
}

export class FrameFault extends Error {
  readonly code: "mount-missing" | "runtime-error";
  readonly line?: number;

  constructor(error: FrameError) {
    super(error.message);
    const missingMount = /^(?:referenceerror:\s*)?(?:mount(?:\(\))? (?:is )?(?:missing|not (?:defined|found|a function))|no mount(?:\(\))?(?: function)?\b)/i;
    this.code = error.code === "mount-missing" || (error.code === undefined && missingMount.test(error.message.trim()))
      ? "mount-missing" : "runtime-error";
    this.line = error.line;
  }
}

function prepareFrame(doc: Document, viewport: VisualViewport): HTMLIFrameElement {
  const frame = doc.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    left: "0px",
    // A transparent 1px intersection keeps Chromium scheduling rAF in an
    // opaque-origin iframe (docs/pitfall/1012).
    top: `${1 - viewport.height}px`,
    width: `${viewport.width}px`,
    height: `${viewport.height}px`,
    boxSizing: "content-box",
    margin: "0",
    border: "0",
    padding: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  return frame;
}

export function openPrecheckFrame(
  doc: Document, srcdoc: string, spec: VisualSpec, viewport: VisualViewport, session: string, signal: AbortSignal,
) {
  const host = doc.defaultView;
  if (!host || !doc.body) throw new Error("Visual precheck requires a connected document.");
  signal.throwIfAborted();
  const frame = prepareFrame(doc, viewport);
  frame.srcdoc = srcdoc;

  let pending: ((reply: Reply) => void) | undefined;
  let fault: FrameFault | undefined;
  const onMessage = (event: MessageEvent<unknown>) => {
    const source = frame.contentWindow;
    if (!source || event.source !== source || !isReply(event.data, session)) return;
    if (event.data.type === "error") fault = new FrameFault(event.data);
    pending?.(event.data);
  };
  host.addEventListener("message", onMessage);

  function exchange<T extends Reply["type"]>(expected: T, send: () => void, until = signal): Promise<ReplyOf<T>> {
    return new Promise((resolve, reject) => {
      until.throwIfAborted();
      if (fault && expected !== "disposed") throw fault;
      const finish = () => {
        pending = undefined;
        until.removeEventListener("abort", abort);
      };
      const abort = () => {
        finish();
        reject(until.reason);
      };
      pending = (reply) => {
        if (reply.type === expected) {
          finish();
          resolve(reply as ReplyOf<T>);
        } else if (reply.type === "error" && expected !== "disposed") {
          finish();
          reject(fault);
        }
      };
      until.addEventListener("abort", abort, { once: true });
      try {
        send();
      } catch (error) {
        finish();
        reject(error);
      }
    });
  }

  function post(command: Request) {
    const target = frame.contentWindow;
    if (!target) throw new Error("Visual precheck iframe has no content window.");
    target.postMessage({ ...command, session } satisfies Command, "*");
  }

  return {
    ready() {
      // Some documents bootstrap from their srcdoc. They can acknowledge ready
      // before load or ignore an idempotent init if it arrives after mounting.
      const onLoad = () => {
        if (pending && frame.contentWindow) post({ type: "init", spec, viewport });
      };
      return exchange("ready", () => {
        frame.addEventListener("load", onLoad, { once: true });
        doc.body.append(frame);
      }).finally(() => frame.removeEventListener("load", onLoad));
    },
    capture: () => exchange("captured", () => post({ type: "capture" })),
    probe: (actions: Extract<Command, { type: "probe" }>["actions"]) =>
      exchange("measured", () => post({ type: "probe", actions })),
    async close() {
      try {
        if (frame.contentWindow && !signal.aborted) {
          const disposal = new AbortController();
          const abort = () => disposal.abort();
          signal.addEventListener("abort", abort, { once: true });
          const timer = setTimeout(abort, 80);
          try {
            await exchange("disposed", () => post({ type: "dispose" }), disposal.signal);
          } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
          }
        } else if (frame.contentWindow) {
          post({ type: "dispose" });
        }
      } catch {
        // A silent or failed frame is destroyed even without a disposal reply.
      } finally {
        host.removeEventListener("message", onMessage);
        frame.remove();
      }
    },
  };
}

export function decodeSnapshot({ png, width, height }: ReplyOf<"captured">): NonNullable<PrecheckResult["snapshot"]> {
  const encoded = png.replace(/^data:image\/png;base64,/i, "");
  const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  const ihdr = [0, 0, 0, 13, 73, 72, 68, 82];
  if (bytes.length < 33 || !signature.every((byte, index) => bytes[index] === byte) ||
      !ihdr.every((byte, index) => bytes[index + 8] === byte)) {
    throw new Error("The visual frame did not return a PNG snapshot.");
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(16) !== width || header.getUint32(20) !== height) {
    throw new Error("The visual frame reported dimensions that differ from the PNG snapshot.");
  }
  return { bytes, width, height };
}
