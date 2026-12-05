import { describe, expect, test } from "bun:test";
import type { FrameToHost, HostToFrame, VisualSpec, VisualViewport } from "../../../src/visuals/contract";
import { livePrecheck, type AcquirePrecheckSlot } from "../../../src/visuals/precheck";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=";
const spec: VisualSpec = { code: "function mount() {}", caption: "Example", summary: "A test visual", libraries: [], data: null };

class FakeFrame extends EventTarget {
  readonly attributes = new Map<string, string>();
  readonly style: Partial<CSSStyleDeclaration> = {};
  attached = false;
  srcdoc = "";
  tabIndex = 0;
  constructor(readonly contentWindow: { postMessage: (command: HostToFrame, origin: string) => void }) { super(); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  remove() { this.attached = false; }
}

interface FrameExchange {
  command: HostToFrame;
  send: (data: unknown, source?: object) => void;
  normal: () => void;
}

function fakeBrowser(onCommand: (exchange: FrameExchange) => void = ({ normal }) => normal()) {
  const host = new EventTarget();
  const frames: FakeFrame[] = [];
  const commands: HostToFrame[] = [];
  const activeCounts: number[] = [];
  const body = { append: (node: FakeFrame) => {
    if (node instanceof FakeFrame) {
      node.attached = true;
      activeCounts.push(frames.filter((frame) => frame.attached).length);
      queueMicrotask(() => { if (node.attached) node.dispatchEvent(new Event("load")); });
    }
  } };
  const createElement = (name: string) => {
    if (name === "div") return { dataset: {}, hidden: false, remove: () => {} };
    const frame = new FakeFrame({ postMessage(command, origin) {
      expect(origin).toBe("*");
      expect(frame.attached).toBe(true);
      commands.push(command);
      const send = (data: unknown, source = frame.contentWindow as object) => {
        queueMicrotask(() => host.dispatchEvent(Object.assign(new Event("message"), { source, data })));
      };
      const { session } = command;
      const answer = (reply: FrameToHost) => send(reply);
      const normal = () => {
        switch (command.type) {
          case "init": answer({ type: "ready", session }); break;
          case "capture": answer({ type: "captured", session, width: 1, height: 1, png: `data:image/png;base64,${PNG}` }); break;
          case "probe": answer({
            type: "measured", session, measures: command.actions.flatMap((action) => action.kind === "measure"
              ? [{ label: action.label, fingerprint: "static", painted: true, nonFinite: 0, items: [] }]
              : []),
          }); break;
          case "dispose": answer({ type: "disposed", session }); break;
        }
      };
      onCommand({ command, send, normal });
    } });
    frames.push(frame);
    return frame;
  };
  const document = {
    createElement, body, defaultView: Object.assign(host, {
      devicePixelRatio: 3,
      getComputedStyle: (sample: { dataset: DOMStringMap }) => ({ getPropertyValue: (name: string) =>
        name === "--foreground" && sample.dataset.readerPaper === "dark" ? " #eeeeee " : "",
      }),
    }),
  } as unknown as Document;
  const buildFrameDocument = (_spec: VisualSpec, viewport: VisualViewport, session: string) => JSON.stringify({ viewport, session });
  return { document, buildFrameDocument, frames, commands, activeCounts };
}

describe("live visual precheck", () => {
  test("captures before mutations and probes four real-sized sandbox frames under one retained page lease", async () => {
    const browser = fakeBrowser(({ command, send, normal }) => {
      if (command.type === "init") {
        send({ type: "error", session: command.session, message: "Wrong window" }, {});
        send({ type: "error", session: "wrong session", message: "Wrong session" });
        send({ type: "error", session: command.session, message: false });
      }
      if (command.type === "probe") send({ type: "measured", session: command.session, measures: [{ label: "bad" }] });
      normal();
    });
    const order: string[] = [];
    const acquireSlot: AcquirePrecheckSlot = async ({ webgl, signal }) => {
      expect(webgl).toBe(false);
      expect(signal.aborted).toBe(false);
      order.push("lease");
      return () => {
        expect(browser.frames[browser.frames.length - 1]?.attached).toBe(false);
        expect(browser.commands[browser.commands.length - 1]?.type).toBe("dispose");
        order.push("release");
      };
    };
    const result = await livePrecheck({ ...browser, acquireSlot })(spec);
    expect(result).toMatchObject({ ok: true, issues: [], snapshot: { width: 1, height: 1 } });
    expect(result.snapshot?.bytes[0]).toBe(137);
    expect(browser.commands.map((command) => command.type)).toEqual([
      "init", "capture", "probe", "dispose", "init", "probe", "dispose", "init", "probe", "dispose", "init", "probe", "dispose",
    ]);
    const inits = browser.commands.filter((command) => command.type === "init");
    expect(inits.map(({ viewport }) => [viewport.width, viewport.height, viewport.theme, viewport.pixelRatio])).toEqual([
      [680, 425, "light", 2], [680, 425, "dark", 2], [320, 240, "light", 2], [320, 240, "dark", 2],
    ]);
    expect(inits[1].viewport.colors).toMatchObject({ fg: "#eeeeee", bg: "black" });
    expect(new Set(inits.map(({ session }) => session)).size).toBe(4);
    expect(browser.activeCounts).toEqual([1, 1, 1, 1]);
    expect(order).toEqual(["lease", "release"]);
    const first = browser.frames[0];
    expect(first.attributes.get("sandbox")).toBe("allow-scripts");
    expect(first.attributes.get("aria-hidden")).toBe("true");
    expect(first.tabIndex).toBe(-1);
    expect(first.style).toMatchObject({ width: "680px", height: "425px", top: "-424px", opacity: "0" });
  });

  test("carries frame faults through with their source line and reproduction condition", async () => {
    const missing = fakeBrowser(({ command, send, normal }) => {
      if (command.type === "init") send({ type: "error", session: command.session, message: "mount() is missing" });
      else normal();
    });
    expect(await livePrecheck(missing)(spec)).toMatchObject({ ok: false, issues: [{ code: "mount-missing", at: "mount" }] });
    expect(missing.frames[0].attached).toBe(false);

    const broken = fakeBrowser(({ command, send, normal }) => {
      if (command.type === "probe") send({ type: "error", session: command.session, message: "Cannot read point", line: 24 });
      else normal();
    });
    expect(await livePrecheck(broken)(spec)).toMatchObject({
      ok: false, snapshot: { width: 1, height: 1 }, issues: [{ code: "runtime-error", at: "probe", line: 24 }],
    });
    expect(broken.frames[0].attached).toBe(false);
  });

  test("rejects a partial probe response and a snapshot with mismatched PNG dimensions", async () => {
    const partial = fakeBrowser(({ command, send, normal }) => {
      if (command.type === "probe") send({ type: "measured", session: command.session, measures: [] });
      else normal();
    });
    expect(await livePrecheck(partial)(spec)).toMatchObject({ ok: false, issues: [{ code: "runtime-error", at: "probe" }] });

    const wrongSize = fakeBrowser(({ command, send, normal }) => {
      if (command.type === "capture") send({ type: "captured", session: command.session, png: `data:image/png;base64,${PNG}`, width: 2, height: 1 });
      else normal();
    });
    const result = await livePrecheck(wrongSize)(spec);
    expect(result).toMatchObject({ ok: false, issues: [{ code: "runtime-error", at: "initial capture" }] });
    expect(result.snapshot).toBeUndefined();
  });

  test("spends its budget waiting for a lease and immediately releases a late grant", async () => {
    const browser = fakeBrowser();
    let grant!: (release: () => void) => void;
    const acquireSlot: AcquirePrecheckSlot = ({ webgl }) => new Promise((resolve) => {
      expect(webgl).toBe(true);
      grant = resolve;
    });
    const result = await livePrecheck({ ...browser, budgetMs: 15, acquireSlot })({ ...spec, libraries: ["three"] });
    expect(result).toMatchObject({ ok: false, issues: [{ code: "timeout", at: "waiting for a live frame slot" }] });
    expect(browser.frames).toHaveLength(0);
    await new Promise<void>((released) => grant(released));
    expect(browser.frames).toHaveLength(0);
  });

  test("times out during a probe, preserving the initial snapshot and removing the frame", async () => {
    const browser = fakeBrowser(({ command, normal }) => { if (command.type !== "probe") normal(); });
    const result = await livePrecheck({ ...browser, budgetMs: 20 })(spec);
    expect(result).toMatchObject({ ok: false, snapshot: { width: 1, height: 1 }, issues: [{ code: "timeout", at: "probe" }] });
    expect(browser.frames[0].attached).toBe(false);
  });

  test("aborts an attached frame and lets the next runner use the global lease", async () => {
    const controller = new AbortController();
    let started!: () => void;
    const mounted = new Promise<void>((resolve) => { started = resolve; });
    let dispose!: () => void;
    const disposing = new Promise<void>((resolve) => {
      dispose = resolve;
    });
    let acknowledgeDisposal!: () => void;
    const stuck = fakeBrowser(({ command, normal }) => {
      if (command.type === "init") started();
      if (command.type === "dispose") {
        acknowledgeDisposal = normal;
        dispose();
      }
    });
    const next = fakeBrowser();
    const running = livePrecheck(stuck)(spec, { signal: controller.signal });
    await mounted;
    const queued = livePrecheck(next)(spec);
    await Promise.resolve();
    expect(next.frames).toHaveLength(0);
    controller.abort();
    await disposing;
    expect(stuck.frames[0].attached).toBe(true);
    expect(next.frames).toHaveLength(0);
    acknowledgeDisposal();
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
    expect(stuck.frames[0].attached).toBe(false);
    expect(await queued).toMatchObject({ ok: true });
  });
});
