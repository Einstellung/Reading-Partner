import { PRECHECK_BUDGET_MS, type FrameToHost, type HostToFrame, type ProbeAction, type VisualViewport } from "../contract";
import { controlAnimation } from "./animation";
import { captureFrame } from "./capture";
import { inspectProbeControls, measureFrame, monitorCanvasNumbers } from "./measure";
import { isHostMessage } from "./protocol";
import { limitWebGL, manageThree } from "./webgl";

type Hooks = {
  resize?(viewport: VisualViewport): void;
  seek?(t: number): void;
  dispose?(): void;
};

type Three = Parameters<typeof manageThree>[0];

declare function mount(options: {
  root: HTMLElement;
  data: unknown;
  libs: Record<string, unknown>;
  viewport: VisualViewport;
}): void | Hooks | Promise<void | Hooks>;

type Outbound = FrameToHost extends infer Message ? Message extends FrameToHost ? Omit<Message, "session"> : never : never;

const root = document.getElementById("viz-root") as HTMLElement;
const script = document.currentScript as HTMLScriptElement;
const session = script.dataset.session!;
const modelName = "reading-partner-visual-model.js";
const modelOffset = Number(script.dataset.modelOffset);
let modelLines = 0;
let evaluatingModel = false;
let viewport: VisualViewport = JSON.parse(script.dataset.viewport!);
const globals = window as Window & { d3?: unknown; THREE?: Three; katex?: unknown };
const drawFailures = monitorCanvasNumbers();
const animation = controlAnimation();
const dropWebGL = limitWebGL(script.dataset.webgl === "true");
const three = globals.THREE && manageThree(globals.THREE, () => viewport.pixelRatio);
const libs = { d3: globals.d3, THREE: three?.library, katex: globals.katex };
let hooks: Hooks | void;
let phase: "waiting" | "mounting" | "ready" | "disposed" = "waiting";
let earlyError: Extract<Outbound, { type: "error" }> | undefined;
let pending = Promise.resolve();

function send(message: Outbound) {
  parent.postMessage({ ...message, session }, "*");
}

function relativeLine(line: number | undefined): number | undefined {
  const relative = (line ?? 0) - modelOffset;
  return relative >= 1 && relative <= modelLines ? relative : undefined;
}

function fail(reason: unknown, documentLine?: number, text?: string) {
  const stack = reason instanceof Error ? reason.stack : undefined;
  // WebKit can ignore sourceURL for classic scripts injected into srcdoc.
  const lines = [...(stack ?? "").matchAll(/(?:reading-partner-visual-model\.js|about:srcdoc):(\d+):\d+/g)];
  const line = relativeLine(documentLine) ?? lines.map((match) => relativeLine(Number(match[1]))).find(Boolean);
  const message = (text ?? (reason instanceof Error ? reason.message : String(reason))).slice(0, 2000);
  const error = { type: "error" as const, message, ...(line === undefined ? {} : { line }) };
  if (evaluatingModel) earlyError ??= error;
  else if (phase !== "disposed") send(error);
}

window.addEventListener("error", (event) => {
  if (event instanceof ErrorEvent) fail(event.error, event.lineno, event.message);
});
window.addEventListener("unhandledrejection", (event) => fail(event.reason));
document.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest("a[href],a[xlink\\:href]")) event.preventDefault();
}, true);
root.addEventListener("webglcontextlost", () => {
  if (phase === "ready") fail(new Error("The visual lost its WebGL context"));
}, true);

function applyViewport(next: VisualViewport) {
  const paused = next.width === 0 && next.height === 0;
  animation.pause(paused);
  if (paused) return;
  const html = document.documentElement;
  html.style.colorScheme = next.theme;
  for (const [name, color] of Object.entries(next.colors)) html.style.setProperty(`--viz-${name}`, color);
  html.toggleAttribute("data-reduced-motion", next.reducedMotion);
  viewport = next;
}

applyViewport(viewport);

function checkCanvas() {
  if (root.querySelectorAll("canvas").length > 1) throw new Error("A visual can use only one canvas");
}

const mutations = new MutationObserver(() => {
  if (phase !== "ready") return;
  try {
    checkCanvas();
  } catch (error) {
    fail(error);
  }
});
mutations.observe(root, { childList: true, subtree: true });

function disposed(): boolean {
  return phase === "disposed";
}

function waitForPaint(frames: number): Promise<void> {
  return new Promise((resolve) => {
    const onFrame = () => {
      if (--frames > 0) {
        scheduled = requestAnimationFrame(onFrame);
      } else {
        clearTimeout(timer);
        resolve();
      }
    };
    let scheduled = requestAnimationFrame(onFrame);
    const timer = setTimeout(() => {
      cancelAnimationFrame(scheduled);
      resolve();
    }, 80);
  });
}

async function initialize(message: Extract<HostToFrame, { type: "init" }>) {
  if (phase !== "waiting") return;
  phase = "mounting";
  applyViewport(message.viewport);
  // Construct a classic script through the DOM so HTML parsing can't alter the model source.
  const model = document.createElement("script");
  model.nonce = script.nonce;
  modelLines = message.spec.code.split(/\r\n|[\n\r\u2028\u2029]/).length;
  model.textContent = `${"\n".repeat(modelOffset)}${message.spec.code}\n//# sourceURL=${modelName}`;
  evaluatingModel = true;
  document.body.append(model);
  evaluatingModel = false;
  if (earlyError) {
    send(earlyError);
    return;
  }
  if (typeof mount !== "function") {
    send({ type: "error", code: "mount-missing", message: "The visual code must define mount({ root, data, libs, viewport })" });
    return;
  }
  hooks = await mount({ root, data: message.spec.data, libs, viewport });
  if (disposed()) {
    hooks?.dispose?.();
    return;
  }
  checkCanvas();
  // Give a model's initial drawing callback and bundled fonts a chance to settle.
  await document.fonts?.ready;
  await waitForPaint(2);
  if (disposed()) return;
  phase = "ready";
  send({ type: "ready", height: root.scrollHeight, probe: inspectProbeControls(root, typeof hooks?.seek === "function") });
}

async function probe(actions: ProbeAction[]) {
  const measures = [];
  for (const action of actions) {
    if (disposed()) return;
    switch (action.kind) {
      case "seek": hooks?.seek?.(action.t); break;
      case "wait": await new Promise((resolve) => setTimeout(resolve, Math.min(PRECHECK_BUDGET_MS, action.ms))); break;
      case "measure":
        await waitForPaint(2);
        if (!disposed()) measures.push(measureFrame(root, action.label, drawFailures()));
        break;
      case "input": {
        const element = root.querySelector(action.selector);
        if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)) {
          throw new Error(`No input control matches ${action.selector}`);
        }
        element.value = String(action.value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
        break;
      }
      case "click": {
        const element = root.querySelector(action.selector);
        if (!element) throw new Error(`No element matches ${action.selector}`);
        if (element instanceof HTMLElement) element.click();
        else element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        break;
      }
    }
  }
  if (!disposed()) send({ type: "measured", measures });
}

function dispose() {
  phase = "disposed";
  mutations.disconnect();
  try {
    hooks?.dispose?.();
  } catch (error) {
    console.warn("Visual dispose failed", error);
  } finally {
    try {
      three?.dispose();
    } finally {
      dropWebGL();
      animation.dispose();
      root.replaceChildren();
      send({ type: "disposed" });
    }
  }
}

async function handle(message: Exclude<HostToFrame, { type: "dispose" }>) {
  if (message.type === "init") return initialize(message);
  if (phase !== "ready") return;
  switch (message.type) {
    case "viewport":
      applyViewport(message.viewport);
      if (message.viewport.width > 0 && message.viewport.height > 0) hooks?.resize?.(viewport);
      break;
    case "seek": hooks?.seek?.(message.t); break;
    case "probe": await probe(message.actions); break;
    case "capture": {
      const result = await captureFrame(root);
      if (!disposed()) send({ type: "captured", ...result });
      break;
    }
  }
}

window.addEventListener("message", (event) => {
  if (event.source !== parent || !isHostMessage(event.data, session)) return;
  const message = event.data;
  if (message.type === "dispose") {
    if (!disposed()) dispose();
  } else {
    pending = pending.then(() => handle(message)).catch(fail);
  }
});
window.addEventListener("pagehide", () => { if (!disposed()) dispose(); });
