import { describe, expect, test } from "bun:test";
import { assembleFrameDocument, type FrameAssets } from "../../../src/visuals/frame/document";
import { isFrameMessage, isHostMessage } from "../../../src/visuals/frame/protocol";
import type { VisualSpec, VisualViewport } from "../../../src/visuals/contract";

const viewport: VisualViewport = {
  width: 320, height: 240, theme: "dark", pixelRatio: 2, reducedMotion: true,
  colors: { bg: "#111", fg: "#fff", muted: "#bbb", line: "#555", accent: "#ada" },
};
const assets: FrameAssets = {
  runtime: 'window.visualTest = "</script>";',
  libraries: {
    d3: { js: "window.testD3 = 1;" },
    katex: { js: "window.testKatex = 1;", css: "@font-face{src:url(data:font/woff2;base64,AA==)}" },
  },
};
const spec: VisualSpec = {
  code: 'function mount() { return "<!--<script></script>"; }',
  libraries: ["katex", "katex"], caption: "Formula", summary: "An example formula", data: null,
};

describe("visual frame document", () => {
  test("includes the restrictive CSP and only the requested library script and data fonts", () => {
    const html = assembleFrameDocument(spec, viewport, 'session"><img>', assets);
    expect(html).toContain("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'");
    expect(html).toContain('data-session="session&quot;&gt;&lt;img&gt;"');
    expect(html).toContain("data:font/woff2;base64,AA==");
    expect(html.match(/window\.testKatex/g)).toHaveLength(1);
    expect(html).not.toContain("window.testD3");
    expect(html).not.toContain(spec.code);
    expect(html).toContain('"<\\/script>"');
  });

  test("uses the packaged app nonce for every inline script", () => {
    const html = assembleFrameDocument(spec, viewport, "session", assets, "nonce-123==");
    expect(html).toContain("script-src 'nonce-nonce-123=='");
    expect(html.match(/<script nonce="nonce-123=="/g)).toHaveLength(2);
  });

  test("rejects an unavailable library explicitly", () => {
    expect(() => assembleFrameDocument({ ...spec, libraries: ["three"] }, viewport, "session", assets))
      .toThrow("Visual library unavailable: three");
  });
});

describe("visual frame protocol", () => {
  test("checks the session and host message shape, including the pause viewport", () => {
    const init = { type: "init", spec, viewport, session: "session" };
    expect(isHostMessage(init, "session")).toBe(true);
    expect(isHostMessage(init, "other")).toBe(false);
    expect(isHostMessage({ ...init, viewport: { ...viewport, pixelRatio: 3 } }, "session")).toBe(false);
    expect(isHostMessage({ type: "viewport", viewport: { ...viewport, width: 0, height: 0 }, session: "session" }, "session")).toBe(true);
    expect(isHostMessage({ type: "probe", actions: [{ kind: "seek", t: NaN }], session: "session" }, "session")).toBe(false);
  });

  test("validates control inventory and measurement metadata", () => {
    const session = "session";
    const ready = {
      type: "ready", session, probe: {
        seek: true, steps: [0, 0.25, 1],
        controls: [{ selector: "#slider", values: [0, 100] }, { selector: "#next", click: true }],
      },
    };
    expect(isFrameMessage(ready, session)).toBe(true);
    expect(isFrameMessage({ ...ready, probe: { ...ready.probe, steps: [1.01] } }, session)).toBe(false);
    expect(isFrameMessage({ ...ready, probe: { seek: true, controls: [{ selector: "#slider", values: [Infinity] }] } }, session)).toBe(false);

    const item = {
      id: "#grid", kind: "text", fontSize: 14, line: 5, allowOverlap: true,
      rect: { x: 30, y: 30, width: 30, height: 20 },
    };
    const measured = { type: "measured", session, measures: [{ label: "initial", painted: true, nonFinite: 0, fingerprint: "frame", items: [item] }] };
    expect(isFrameMessage(measured, session)).toBe(true);
    for (const invalid of [{ fontSize: "14" }, { line: -1 }, { allowOverlap: "allow" }]) {
      const sample = { ...measured.measures[0], items: [{ ...item, ...invalid }] };
      expect(isFrameMessage({ ...measured, measures: [sample] }, session)).toBe(false);
    }
  });

  test("checks reply fields and accepts only known frame message variants", () => {
    expect(isFrameMessage({ type: "error", message: "oops", line: 2, session: "session" }, "session")).toBe(true);
    expect(isFrameMessage({ type: "error", message: "oops", line: 0, session: "session" }, "session")).toBe(false);
    expect(isFrameMessage({ type: "measured", measures: [], session: "session" }, "session")).toBe(true);
    expect(isFrameMessage({ type: "measured", measures: [{ painted: true }], session: "session" }, "session")).toBe(false);
    expect(isFrameMessage({ type: "activate", session: "session" }, "session")).toBe(false);
  });
});
