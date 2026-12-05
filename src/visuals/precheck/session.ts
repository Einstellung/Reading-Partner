import type { FrameToHost, HostToFrame, PrecheckResult, VisualSpec, VisualViewport } from "../contract";
import { isFrameMessage } from "../frame/protocol";

type ReplyOf<T> = Extract<FrameToHost, { type: T }>;
type Command = Exclude<HostToFrame, { type: "viewport" | "seek" }>;
type Request =
  | { type: "init"; spec: VisualSpec; viewport: VisualViewport }
  | { type: "capture" }
  | { type: "probe"; actions: Extract<Command, { type: "probe" }>["actions"] }
  | { type: "dispose" };

export class FrameFault extends Error {
  readonly code: "mount-missing" | "runtime-error";
  readonly line?: number;

  constructor(error: ReplyOf<"error">) {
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

  let pending: ((reply: FrameToHost) => void) | undefined;
  let fault: FrameFault | undefined;
  const onMessage = (event: MessageEvent<unknown>) => {
    const source = frame.contentWindow;
    if (!source || event.source !== source || !isFrameMessage(event.data, session)) return;
    if (event.data.type === "error") fault = new FrameFault(event.data);
    pending?.(event.data);
  };
  host.addEventListener("message", onMessage);

  function exchange<T extends FrameToHost["type"]>(expected: T, send: () => void, until = signal): Promise<ReplyOf<T>> {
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
        if (frame.contentWindow) {
          // End sampling as soon as its signal fires. Keep one short window
          // for the frame to release resources before the iframe is removed.
          const disposal = new AbortController();
          const timer = setTimeout(() => disposal.abort(), 80);
          try {
            await exchange("disposed", () => post({ type: "dispose" }), disposal.signal);
          } finally {
            clearTimeout(timer);
          }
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
  const encoded = png.slice("data:image/png;base64,".length);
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
