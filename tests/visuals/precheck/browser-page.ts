import type { FrameMeasure, FrameToHost, HostToFrame, VisualViewport } from "../../../src/visuals/contract";
import { livePrecheck } from "../../../src/visuals/precheck";

function fixtureFrame(session: string) {
  const canvas = document.createElement("canvas");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.id = "amount";
  slider.value = "50";
  slider.style.cssText = "position:absolute;left:20px;top:120px;width:150px;height:44px";
  document.body.append(canvas, slider);

  const context = canvas.getContext("2d")!;
  let viewport: VisualViewport;
  let progress = 0;
  let barWidth = 0;
  let renderTicks = 0;

  function send(message: FrameToHost | { type: "fixture"; session: string; phase: string; detail: unknown }) {
    parent.postMessage(message, "*");
  }

  function report(phase: string, detail: unknown) {
    send({ type: "fixture", session, phase, detail });
  }

  function paint() {
    barWidth = 50 + progress * 100 + Number(slider.value);
    context.fillStyle = viewport.colors.bg;
    context.fillRect(0, 0, innerWidth, innerHeight);
    context.fillStyle = viewport.colors.accent;
    context.fillRect(20, 64, barWidth, 24);
    context.fillStyle = viewport.colors.fg;
    context.font = "18px sans-serif";
    context.fillText("Progress " + progress, 20, 42);
  }

  async function rendered() {
    // A posted measurement depends on actual render ticks inside the iframe.
    for (let i = 0; i < 2; i++) {
      await new Promise(requestAnimationFrame);
      renderTicks++;
    }
    paint();
  }

  window.addEventListener("message", async (event: MessageEvent<HostToFrame>) => {
    const message = event.data;
    if (event.source !== parent || message.session !== session) return;

    switch (message.type) {
      case "init":
        viewport = message.viewport;
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        await rendered();
        report("init", { width: innerWidth, height: innerHeight, theme: viewport.theme, renderTicks });
        parent.postMessage({
          type: "ready", session,
          probe: {
            seek: true,
            steps: [0, 0.25, 0.75, 1],
            controls: [{ selector: "#amount", values: [0, 100] }],
          },
        }, "*");
        break;
      case "capture":
        report("capture", { progress, value: Number(slider.value), renderTicks });
        send({ type: "captured", session, png: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height });
        break;
      case "probe": {
        const measures: FrameMeasure[] = [];
        for (const action of message.actions) {
          switch (action.kind) {
            case "seek":
              progress = action.t;
              report("seek", action.t);
              break;
            case "input":
              if (action.selector !== "#amount") throw new Error("Unexpected input selector");
              slider.value = String(action.value);
              report("input", Number(slider.value));
              break;
            case "wait":
              await new Promise((resolve) => setTimeout(resolve, action.ms));
              break;
            case "measure": {
              await rendered();
              const { x, y, width, height } = slider.getBoundingClientRect();
              measures.push({
                label: action.label,
                painted: true,
                nonFinite: 0,
                items: [
                  { id: "#amount", kind: "control", rect: { x, y, width, height } },
                  { id: "#bar", kind: "mark", rect: { x: 20, y: 64, width: barWidth, height: 24 } },
                ],
                fingerprint: String(barWidth),
              });
              report("measure", { progress, value: Number(slider.value), barWidth, renderTicks });
              break;
            }
          }
        }
        send({ type: "measured", session, measures });
        break;
      }
      case "dispose":
        report("dispose", renderTicks);
        send({ type: "disposed", session });
        break;
    }
  });
}

export async function runBrowserPrecheck() {
  const trace: {
    phase: string;
    session: string;
    origin: string;
    detail: unknown;
    hostBox: { x: number; y: number; width: number; height: number; opacity: string };
  }[] = [];
  const listener = (event: MessageEvent) => {
    if (event.data?.type !== "fixture") return;
    const iframe = Array.from(document.querySelectorAll("iframe")).find((frame) => frame.contentWindow === event.source);
    if (!iframe) return;
    const { x, y, width, height } = iframe.getBoundingClientRect();
    const { phase, session, detail } = event.data;
    trace.push({ phase, session, origin: event.origin, detail, hostBox: { x, y, width, height, opacity: getComputedStyle(iframe).opacity } });
  };
  window.addEventListener("message", listener);
  try {
    const precheck = livePrecheck({
      buildFrameDocument(_spec, _viewport, session) {
        return `<!doctype html>
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
          <style>body{margin:0;overflow:hidden}</style>
          <body><script>(${fixtureFrame.toString()})(${JSON.stringify(session)})</script>`;
      },
    });
    const started = performance.now();
    const result = await precheck({
      code: "function mount() {}",
      libraries: [],
      caption: "Progress bar",
      summary: "A progress bar controlled by seek and input.",
      data: null,
    });
    const snapshot = result.snapshot && { ...result.snapshot, bytes: Array.from(result.snapshot.bytes) };
    return {
      ...result, snapshot, trace, elapsedMs: performance.now() - started,
      remainingFrames: document.querySelectorAll("iframe").length,
    };
  } finally {
    window.removeEventListener("message", listener);
  }
}

Object.assign(window, { runBrowserPrecheck });
