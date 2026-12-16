import {
  PRECHECK_BUDGET_MS,
  type FrameToHost,
  type HostToFrame,
  type VisualSemanticState,
  type VisualSpec,
  type VisualStateSource,
  type VisualViewport,
} from "../contract";
import { visualBudget, visualPixelRatio } from "./budget";
import { buildFrameDocument } from "./document";
import { isFrameMessage } from "./protocol";
import {
  isSemanticStateEmpty,
  mergeSemanticState,
  sanitizeSemanticState,
  stepContextFrom,
  visualStateStore,
  type VisualStateStore,
} from "./state-store";

const HEARTBEAT_MS = 5_000;
const DISPOSE_MS = 150;

type Request = HostToFrame extends infer Message ? Message extends HostToFrame ? Omit<Message, "session"> : never : never;

function readViewport(box: HTMLElement, motion: MediaQueryList): VisualViewport {
  const { width, height } = box.getBoundingClientRect();
  const style = getComputedStyle(box);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const dark = !!box.closest('[data-reader-paper="dark"], [data-theme="dark"]') || style.colorScheme === "dark";
  return {
    width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)),
    pixelRatio: visualPixelRatio(window.devicePixelRatio), theme: dark ? "dark" : "light",
    colors: {
      bg: color("--background", "white"), fg: color("--foreground", "black"),
      muted: color("--muted-foreground", "dimgray"), line: color("--border", "gainsboro"), accent: color("--accent-line", "darkgreen"),
    },
    reducedMotion: motion.matches,
  };
}

interface LiveVisualOptions {
  initialState?: VisualSemanticState;
  buildFrameDocument?: typeof buildFrameDocument;
  ready(): void;
  state?(state: VisualSemanticState, source: VisualStateSource): void;
  failed(error: Extract<FrameToHost, { type: "error" }>): void;
}

function mountFrame(box: HTMLElement, spec: VisualSpec, options: LiveVisualOptions) {
  const session = crypto.randomUUID();
  const iframe = document.createElement("iframe");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.title = spec.caption || "Interactive visual";
  iframe.className = "absolute inset-0 block size-full border-0 invisible";
  iframe.srcdoc = (options.buildFrameDocument ?? buildFrameDocument)(spec, readViewport(box, motion), session);

  let loaded = false;
  let ready = false;
  let paused = false;
  let finished = false;
  let failed = false;
  let lastViewport = "";
  let pendingCommand: { kind: "seek"; t: number } | { kind: "state"; state: VisualSemanticState } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let waitingForHeartbeat = false;
  let disposed: (() => void) | undefined;
  let disposing: Promise<void> | undefined;

  function send(message: Request) {
    iframe.contentWindow?.postMessage({ ...message, session }, "*");
  }
  function error(message: string) {
    fail({ type: "error", session, message });
  }
  function fail(message: Extract<FrameToHost, { type: "error" }>) {
    if (failed || disposing || finished) return;
    failed = true;
    options.failed(message);
  }
  function load() {
    if (loaded) {
      error("The visual frame navigated away");
      return;
    }
    loaded = true;
    send({
      type: "init",
      spec,
      viewport: readViewport(box, motion),
      ...(options.initialState && !isSemanticStateEmpty(options.initialState) ? { initialState: options.initialState } : {}),
    });
  }
  function update() {
    if (!ready || failed || disposing) return;
    const current = readViewport(box, motion);
    const viewport = paused ? { ...current, width: 0, height: 0 } : current;
    const description = JSON.stringify(viewport);
    if (description === lastViewport) return;
    lastViewport = description;
    send({ type: "viewport", viewport });
  }
  function flushPending() {
    if (!ready || failed || disposing || !pendingCommand) return;
    const next = pendingCommand;
    pendingCommand = undefined;
    if (next.kind === "seek") send({ type: "seek", t: next.t });
    else send({ type: "state", state: next.state });
  }
  function message(event: MessageEvent<unknown>) {
    if (event.source !== iframe.contentWindow || !isFrameMessage(event.data, session)) return;
    if (event.data.type === "disposed") disposed?.();
    if (disposing || finished || failed) return;
    switch (event.data.type) {
      case "ready":
        if (ready || !loaded) return;
        ready = true;
        clearTimeout(timer);
        update();
        if (event.data.state && !pendingCommand) options.state?.(event.data.state, "program");
        flushPending();
        iframe.classList.remove("invisible");
        options.ready();
        heartbeat = setInterval(() => {
          if (waitingForHeartbeat) error("The visual frame stopped responding");
          else {
            waitingForHeartbeat = true;
            send({ type: "probe", actions: [] });
          }
        }, HEARTBEAT_MS);
        break;
      case "state":
        options.state?.(event.data.state, event.data.source);
        break;
      case "measured": waitingForHeartbeat = false; break;
      case "error": fail(event.data); break;
    }
  }

  const resize = new ResizeObserver(update);
  resize.observe(box);
  const theme = new MutationObserver(update);
  for (let ancestor: HTMLElement | null = box; ancestor; ancestor = ancestor.parentElement) {
    theme.observe(ancestor, { attributes: true, attributeFilter: ["class", "style", "data-tint", "data-theme", "data-reader-paper"] });
  }
  window.addEventListener("message", message);
  window.addEventListener("resize", update);
  motion.addEventListener("change", update);
  iframe.addEventListener("load", load);
  iframe.addEventListener("error", () => error("The visual frame could not load"));
  timer = setTimeout(() => error("The visual frame timed out"), PRECHECK_BUDGET_MS);
  box.append(iframe);

  return {
    pause(next: boolean) {
      paused = next;
      update();
    },
    seek(t: number) {
      const clamped = Math.min(1, Math.max(0, t));
      if (ready && !failed && !disposing) send({ type: "seek", t: clamped });
      else pendingCommand = { kind: "seek", t: clamped };
    },
    setState(state: VisualSemanticState) {
      const clean = sanitizeSemanticState(state);
      if (ready && !failed && !disposing) send({ type: "state", state: clean });
      else pendingCommand = { kind: "state", state: clean };
    },
    dispose() {
      if (disposing) return disposing;
      iframe.classList.add("invisible");
      resize.disconnect();
      theme.disconnect();
      window.removeEventListener("resize", update);
      motion.removeEventListener("change", update);
      clearTimeout(timer);
      clearInterval(heartbeat);
      disposing = new Promise<void>((resolve) => {
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(deadline);
          window.removeEventListener("message", message);
          iframe.remove();
          resolve();
        };
        const deadline = setTimeout(finish, DISPOSE_MS);
        disposed = finish;
        if (loaded && iframe.isConnected) send({ type: "dispose" });
        else finish();
      });
      return disposing;
    },
  };
}

let liveCards = 0;
let removeLifecycle: (() => void) | undefined;

function retainLifecycle() {
  if (++liveCards === 1) {
    const foreground = () => visualBudget.setForeground(!document.hidden);
    const background = () => visualBudget.setForeground(false);
    // Moving focus into the iframe blurs its parent window without leaving the app.
    const blur = () => { if (!document.hasFocus()) background(); };
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("pagehide", background);
    window.addEventListener("pageshow", foreground);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", foreground);
    foreground();
    removeLifecycle = () => {
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("pagehide", background);
      window.removeEventListener("pageshow", foreground);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", foreground);
      visualBudget.setForeground(!document.hidden);
    };
  }
  return () => { if (--liveCards === 0) removeLifecycle?.(); };
}

export type LiveVisualStatus = "placeholder" | "loading" | "ready" | "failed";

export interface WatchLiveVisualOptions {
  id?: string;
  initialState?: VisualSemanticState;
  store?: VisualStateStore;
  buildFrameDocument?: typeof buildFrameDocument;
  onStatus: (state: LiveVisualStatus) => void;
  onState?: (state: VisualSemanticState, source: VisualStateSource) => void;
}

export interface LiveVisualHandle {
  activate(): void;
  seek(t: number): void;
  setState(state: VisualSemanticState): void;
  getState(): VisualSemanticState | undefined;
  dispose(): void;
}

/** Bind a chat card to the page budget and construct an iframe when granted a slot. */
export function watchLiveVisual(
  box: HTMLElement,
  spec: VisualSpec,
  statusOrOptions: ((state: LiveVisualStatus) => void) | WatchLiveVisualOptions,
): LiveVisualHandle {
  const options: WatchLiveVisualOptions = typeof statusOrOptions === "function"
    ? { onStatus: statusOrOptions }
    : statusOrOptions;
  const store = options.store ?? visualStateStore;
  const releaseLifecycle = retainLifecycle();
  let visible = false;
  let broken = false;
  let closed = false;
  let live: ReturnType<typeof mountFrame> | undefined;
  let currentState: VisualSemanticState | undefined = options.initialState
    ? sanitizeSemanticState(options.initialState)
    : options.id
      ? store.get(options.id)?.state
      : undefined;

  function persistState(patch: VisualSemanticState, source: VisualStateSource) {
    currentState = mergeSemanticState(currentState, patch);
    if (options.id) {
      store.patch(options.id, currentState, {
        source,
        caption: spec.caption,
        summary: spec.summary,
        step: stepContextFrom(spec.steps, currentState.stepId),
      });
    }
    return currentState;
  }

  const slot = visualBudget.add({
    webgl: spec.libraries.includes("three"),
    mount() {
      options.onStatus("loading");
      try {
        live = mountFrame(box, spec, {
          initialState: currentState,
          buildFrameDocument: options.buildFrameDocument,
          ready: () => options.onStatus("ready"),
          state: (next, source) => {
            const merged = persistState(next, source);
            options.onState?.(merged, source);
          },
          failed: () => {
            broken = true;
            slot.surrender();
            options.onStatus("failed");
          },
        });
      } catch {
        broken = true;
        queueMicrotask(() => {
          if (closed) return;
          slot.surrender();
          options.onStatus("failed");
        });
      }
    },
    pause: (paused) => live?.pause(paused),
    unmount() {
      const frame = live;
      live = undefined;
      if (!closed && !broken) options.onStatus("placeholder");
      return frame?.dispose();
    },
  });
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio > 0;
    slot.visible(visible && !broken);
  });
  intersection.observe(box);
  return {
    activate() {
      broken = false;
      slot.activate();
    },
    seek(t: number) {
      const clamped = Math.min(1, Math.max(0, t));
      persistState({ progress: clamped }, "program");
      live?.seek(clamped);
    },
    setState(state: VisualSemanticState) {
      const merged = persistState(state, "program");
      live?.setState(merged);
    },
    getState() {
      return currentState;
    },
    dispose() {
      closed = true;
      intersection.disconnect();
      slot.dispose();
      releaseLifecycle();
    },
  };
}
