import { afterEach, describe, expect, test } from "bun:test";
import type { JsonValue } from "@earendil-works/chord/json";
import { historyText, replayableHistory } from "../../../src/ai/turn-view/turn-rows";
import type { ToolResult, TurnToolCall } from "../../../src/legion/durable/contract";
import { parseVisualBody } from "../../../src/visuals/body";
import type { VisualGuidedStep, VisualSemanticState, VisualSpec, VisualViewport } from "../../../src/visuals/contract";
import { isFrameMessage, isHostMessage } from "../../../src/visuals/frame/protocol";
import {
  buildVisualStepQuestion,
  createVisualStateContextFormatter,
  createVisualStateStore,
  formatVisualStateForContext,
  sanitizeSemanticState,
  visualStateStore,
} from "../../../src/visuals/frame/state-store";
import { issueVisualSource } from "../../../src/visuals/sources";
import { buildRenderVisualTool } from "../../../src/visuals/tool";
import { useDom } from "../../support/dom";

const { cleanup } = await useDom();

const viewport: VisualViewport = {
  width: 680,
  height: 425,
  theme: "light",
  pixelRatio: 2,
  reducedMotion: false,
  colors: { bg: "#fff", fg: "#111", muted: "#666", line: "#ddd", accent: "#0a6" },
};

const STEPS: VisualGuidedStep[] = [
  {
    id: "step-1",
    title: "初始点云",
    narration: "先看点云，它们保持静止。",
    seek: 0,
    highlight: "点云",
    state: { stepId: "step-1", params: { angleDeg: 0, projectedVariance: 10, totalVariance: 12 }, progress: 0 },
    takeaway: "点云本身不随坐标轴旋转而移动。",
  },
  {
    id: "step-2",
    title: "旋转到 53.1°",
    narration: "转到 53.1 度，单方向投影方差为 4.88，总方差仍是 12。",
    seek: 53.13 / 180,
    highlight: "投影方差条",
    state: { stepId: "step-2", params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 }, progress: 0.295 },
    takeaway: "4.88 是单方向投影方差，总方差 Tr(Σ)=12 守恒。",
  },
];

const SPEC: VisualSpec = {
  code: "function mount({ root }) { root.textContent = 'ok'; }",
  libraries: [],
  caption: "投影方差 vs 总方差",
  summary: "比较单方向投影方差与恒定总方差。",
  data: null,
  steps: STEPS,
};

afterEach(() => {
  cleanup();
  visualStateStore.clear();
});

describe("visual semantic state protocol", () => {
  test("validates init with initialState and steps, plus host/frame state messages", () => {
    const session = "s-1";
    const initialState: VisualSemanticState = {
      stepId: "step-2",
      params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 },
      selectedObject: "projected-bar",
      observation: "单方向投影方差 = 4.88",
      progress: 0.3,
      highlight: "投影方差条",
    };

    expect(isHostMessage({ type: "init", session, spec: SPEC, viewport, initialState }, session)).toBe(true);
    expect(isHostMessage({ type: "state", session, state: initialState }, session)).toBe(true);
    expect(isHostMessage({ type: "state", session, state: { progress: 1.5 } }, session)).toBe(false);
    expect(isHostMessage({ type: "state", session, state: { params: { bad: NaN } } }, session)).toBe(false);

    expect(isFrameMessage({ type: "ready", session, state: initialState }, session)).toBe(true);
    expect(isFrameMessage({ type: "state", session, state: initialState, source: "user" }, session)).toBe(true);
    expect(isFrameMessage({ type: "state", session, state: initialState, source: "program" }, session)).toBe(true);
    expect(isFrameMessage({ type: "state", session, state: initialState, source: "unknown" }, session)).toBe(false);
  });

  test("parseVisualBody stays backward-compatible and validates optional steps", () => {
    const ref = `vs-${"1".repeat(32)}`;
    const base = {
      runtime: 1,
      id: `v-${"a".repeat(32)}`,
      spec: {
        code: SPEC.code,
        libraries: [],
        caption: SPEC.caption,
        summary: SPEC.summary,
        data: [{ ref, label: "示例", value: { lambda1: 10, lambda2: 2 } }],
      },
      sources: [{ ref, label: "示例" }],
      libVersions: {},
    };

    const legacy = parseVisualBody(base);
    expect(legacy).not.toBeNull();
    expect("steps" in legacy!.spec).toBe(false);

    const guided = parseVisualBody({ ...base, spec: { ...base.spec, steps: STEPS } });
    expect(guided?.spec.steps).toEqual(STEPS);

    // Duplicate step IDs rejected
    expect(parseVisualBody({ ...base, spec: { ...base.spec, steps: [STEPS[0], STEPS[0]] } })).toBeNull();
    // Empty steps rejected
    expect(parseVisualBody({ ...base, spec: { ...base.spec, steps: [] } })).toBeNull();
    // Out-of-range seek rejected
    expect(parseVisualBody({ ...base, spec: { ...base.spec, steps: [{ ...STEPS[0], seek: 2 }] } })).toBeNull();
  });

  test("render_visual tool accepts valid steps and rejects invalid steps", async () => {
    const state = new Map<string, JsonValue>();
    const makeCall = (id: string): TurnToolCall => ({
      id,
      turn: "turn-guided",
      signal: undefined,
      async update(key, change) {
        const { state: next, result } = change(structuredClone(state.get(key)));
        state.set(key, structuredClone(next));
        return result;
      },
    });

    const sourceText = await issueVisualSource(makeCall("src"), "示例", { lambda1: 10, lambda2: 2 });
    const sourceRef = sourceText.match(/\bvs-[a-f0-9]{32}\b/)![0];
    const png = {
      bytes: Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nX8AAAAASUVORK5CYII=", "base64")),
      width: 1,
      height: 1,
    };
    const tool = buildRenderVisualTool({
      threadId: "t-guided",
      precheck: async () => ({ ok: true, issues: [], snapshot: png }),
      saveSnapshot: async () => ({ hash: "b".repeat(32), width: 1, height: 1 }),
    });

    const bad = await tool.execute({
      code: SPEC.code,
      libraries: [],
      caption: SPEC.caption,
      summary: SPEC.summary,
      sourceRefs: [sourceRef],
      steps: [],
    }, makeCall("bad")) as ToolResult;
    expect(bad.receipt).toBeNull();
    expect(bad.text).toContain("steps");

    const ok = await tool.execute({
      code: SPEC.code,
      libraries: [],
      caption: SPEC.caption,
      summary: SPEC.summary,
      sourceRefs: [sourceRef],
      steps: STEPS,
    }, makeCall("ok")) as ToolResult;
    const body = parseVisualBody(ok.receipt?.link);
    expect(body?.spec.steps).toEqual(STEPS);
  });
});

describe("shared visual-chat state store and follow-up context", () => {
  test("sanitizes, merges, persists state and formats chat follow-up context", () => {
    const store = createVisualStateStore(() => 1000);
    const id = `v-${"c".repeat(32)}`;

    const sanitized = sanitizeSemanticState({
      stepId: "  rotate-projected ",
      progress: 1.8,
      params: { angleDeg: 53.1, projectedVariance: 4.88, bad: Infinity },
      observation: "单方向投影方差 = 4.88",
    });
    expect(sanitized.stepId).toBe("rotate-projected");
    expect(sanitized.progress).toBe(1);
    expect(sanitized.params).toEqual({ angleDeg: 53.1, projectedVariance: 4.88 });

    const rec = store.patch(id, {
      stepId: "step-2",
      highlight: "投影方差条",
      selectedObject: "projected-bar",
      params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 },
      observation: "方向 53.1° 时单方向投影方差 uᵀΣu = 4.88；总方差 Tr(Σ) = 12 保持不变。",
      progress: 0.295,
    }, {
      source: "user",
      caption: SPEC.caption,
      step: { id: "step-2", title: "旋转到 53.1°", index: 1, total: 2, takeaway: STEPS[1].takeaway },
    });

    const formatted = formatVisualStateForContext(rec);
    expect(formatted).toContain("[Current visual state]");
    expect(formatted).toContain("Step: step-2 (旋转到 53.1°) [2/2]");
    expect(formatted).toContain("Highlight: 投影方差条");
    expect(formatted).toContain("angleDeg=53.1, projectedVariance=4.88, totalVariance=12");
    expect(formatted).toContain("4.88");

    const question = buildVisualStepQuestion(SPEC.caption, rec, STEPS[1]);
    expect(question).toContain("旋转到 53.1°");
    expect(question).toContain("angleDeg=53.1");

    // Regression: switching stepId to one outside spec.steps clears stale step metadata
    const customRec = store.patch(id, { stepId: "custom-exploration", params: { angleDeg: 75 } }, { source: "user" });
    expect(customRec.step).toBeUndefined();
    const customFormatted = formatVisualStateForContext(customRec);
    expect(customFormatted).toContain("Step: custom-exploration");
    expect(customFormatted).not.toContain("step-2");

    // Regression: patching params without changing stepId keeps step metadata intact
    store.patch(id, { stepId: "step-1" }, {
      step: { id: "step-1", title: "初始点云", index: 0, total: 2, takeaway: STEPS[0].takeaway },
    });
    const sameStep = store.patch(id, { params: { angleDeg: 10 } }, { source: "user" });
    expect(sameStep.step?.id).toBe("step-1");
  });

  test("historyText and replayableHistory include active visual state for follow-up questions", () => {
    const id = `v-${"d".repeat(32)}`;
    const row = {
      role: "ai" as const,
      text: "可以拖动角度滑块观察。",
      tools: [{
        name: "render_visual",
        label: "Interactive graphic",
        state: "done" as const,
        receipt: {
          label: "Interactive graphic",
          summary: "投影方差与总方差对照图。",
          link: {
            kind: "visual" as const,
            id,
            runtime: 1,
            spec: SPEC,
            sources: [{ ref: "vs-1", label: "示例 · 特征值 10 与 2" }],
            libVersions: {},
          },
        },
      }],
    };

    // Without live state, output matches legacy format exactly
    expect(historyText(row)).toBe("可以拖动角度滑块观察。\n\n[Interactive graphic] 投影方差与总方差对照图。\nSources: 示例 · 特征值 10 与 2");

    // Once the reader drags to 53.1° (projectedVariance = 4.88), Lumen sees exact state
    const store = createVisualStateStore();
    store.patch(id, {
      stepId: "rotate-projected",
      params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 },
      selectedObject: "projected-bar",
      observation: "方向 53.1° 时单方向投影方差 = 4.88；总方差 Tr(Σ) = 12 保持不变。",
    }, { source: "user" });

    const replayed = replayableHistory([
      row,
      { role: "user", text: "为什么这里突然变成 4.88？" },
    ], { formatVisualState: createVisualStateContextFormatter(store) });

    expect(replayed[0].text).toContain("[Current visual state]");
    expect(replayed[0].text).toContain("angleDeg=53.1");
    expect(replayed[0].text).toContain("projectedVariance=4.88");
    expect(replayed[0].text).toContain("totalVariance=12");
    expect(replayed[1].text).toBe("为什么这里突然变成 4.88？");
  });

  test("session state store preserves user state across offscreen unmount and remount via watchLiveVisual", async () => {
    const { watchLiveVisual } = await import("../../../src/visuals/frame/host");
    const store = createVisualStateStore();
    const visualId = `v-${"e".repeat(32)}`;
    const receivedInits: Array<{ session: string; initialState?: VisualSemanticState }> = [];

    const origCreate = document.createElement.bind(document);
    let currentContentWindow: object | null = null;
    let currentSession = "";

    const origIntersection = globalThis.IntersectionObserver;
    const origResize = globalThis.ResizeObserver;
    const origMatchMedia = window.matchMedia;
    let intersectCb: ((entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void) | undefined;

    (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      constructor(cb: typeof intersectCb) { intersectCb = cb; }
      observe() {}
      disconnect() {}
    };
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    window.matchMedia = (() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;

    document.createElement = ((tag: string) => {
      const node = origCreate(tag);
      if (tag === "iframe") {
        const fakeWin = {
          postMessage(msg: { type: string; session: string; initialState?: VisualSemanticState }) {
            currentSession = msg.session;
            if (msg.type === "init") {
              receivedInits.push({ session: msg.session, initialState: msg.initialState });
              queueMicrotask(() => {
                window.dispatchEvent(Object.assign(new Event("message"), {
                  source: fakeWin,
                  data: { type: "ready", session: msg.session },
                }));
              });
            } else if (msg.type === "dispose") {
              queueMicrotask(() => {
                window.dispatchEvent(Object.assign(new Event("message"), {
                  source: fakeWin,
                  data: { type: "disposed", session: msg.session },
                }));
              });
            }
          },
        };
        currentContentWindow = fakeWin;
        Object.defineProperty(node, "contentWindow", { get: () => fakeWin, configurable: true });
      }
      return node;
    }) as typeof document.createElement;

    const box = origCreate("div");
    document.body.append(box);
    const statesSeen: Array<{ state: VisualSemanticState; source: string }> = [];
    const statuses: string[] = [];

    try {
      const firstWatch = watchLiveVisual(box, SPEC, {
        id: visualId,
        store,
        buildFrameDocument: () => "<!doctype html>",
        onStatus: (s) => statuses.push(s),
        onState: (state, source) => statesSeen.push({ state, source }),
      });
      intersectCb?.([{ isIntersecting: true, intersectionRatio: 1 }]);
      await new Promise((r) => setTimeout(r, 15));
      expect({ statuses, receivedInits: receivedInits.length, hasSession: currentSession.length > 0 }).toEqual({
        statuses: ["loading", "ready"],
        receivedInits: 1,
        hasSession: true,
      });

      // Frame reports user dragging slider to 53.1°
      window.dispatchEvent(Object.assign(new Event("message"), {
        source: currentContentWindow,
        data: {
          type: "state",
          session: currentSession,
          source: "user",
          state: {
            stepId: "step-2",
            params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 },
            observation: "单方向投影方差 = 4.88",
            progress: 0.295,
          },
        },
      }));

      expect(statesSeen).toHaveLength(1);
      expect(statesSeen[0].source).toBe("user");
      expect(store.get(visualId)?.state.params?.angleDeg).toBe(53.1);

      // Dispose (simulates offscreen unload / thread scroll away)
      firstWatch.dispose();
      await new Promise((r) => setTimeout(r, 15));

      // Remount the same visual ID -> must pass persisted initialState in init!
      const secondWatch = watchLiveVisual(box, SPEC, {
        id: visualId,
        store,
        buildFrameDocument: () => "<!doctype html>",
        onStatus: () => {},
      });
      intersectCb?.([{ isIntersecting: true, intersectionRatio: 1 }]);
      await new Promise((r) => setTimeout(r, 15));

      expect(receivedInits).toHaveLength(2);
      expect(receivedInits[0].initialState).toBeUndefined();
      expect(receivedInits[1].initialState).toMatchObject({
        stepId: "step-2",
        params: { angleDeg: 53.1, projectedVariance: 4.88, totalVariance: 12 },
        progress: 0.295,
      });

      secondWatch.dispose();
    } finally {
      box.remove();
      document.createElement = origCreate;
      (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = origIntersection;
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = origResize;
      window.matchMedia = origMatchMedia;
    }
  });

  test("queued setState/seek before ready is not clobbered by ready.state before flushPending", async () => {
    const { watchLiveVisual } = await import("../../../src/visuals/frame/host");
    const store = createVisualStateStore();
    const visualId = `v-${"f".repeat(32)}`;
    const sentCommands: Array<{ type: string; state?: VisualSemanticState }> = [];

    const origCreate = document.createElement.bind(document);
    const origIntersection = globalThis.IntersectionObserver;
    const origResize = globalThis.ResizeObserver;
    const origMatchMedia = window.matchMedia;
    let intersectCb: ((entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void) | undefined;

    (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      constructor(cb: typeof intersectCb) { intersectCb = cb; }
      observe() {}
      disconnect() {}
    };
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    window.matchMedia = (() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;

    let releaseReady: (() => void) | undefined;
    document.createElement = ((tag: string) => {
      const node = origCreate(tag);
      if (tag === "iframe") {
        const fakeWin = {
          postMessage(msg: { type: string; session: string; state?: VisualSemanticState }) {
            sentCommands.push({ type: msg.type, state: msg.state });
            if (msg.type === "init") {
              releaseReady = () => {
                window.dispatchEvent(Object.assign(new Event("message"), {
                  source: fakeWin,
                  data: {
                    type: "ready",
                    session: msg.session,
                    state: { stepId: "step-1", params: { angleDeg: 0 }, progress: 0 },
                  },
                }));
              };
            } else if (msg.type === "dispose") {
              queueMicrotask(() => {
                window.dispatchEvent(Object.assign(new Event("message"), {
                  source: fakeWin,
                  data: { type: "disposed", session: msg.session },
                }));
              });
            }
          },
        };
        Object.defineProperty(node, "contentWindow", { get: () => fakeWin, configurable: true });
      }
      return node;
    }) as typeof document.createElement;

    const box = origCreate("div");
    document.body.append(box);
    const seenStates: VisualSemanticState[] = [];

    try {
      const watch = watchLiveVisual(box, SPEC, {
        id: visualId,
        store,
        buildFrameDocument: () => "<!doctype html>",
        onStatus: () => {},
        onState: (state) => seenStates.push(state),
      });
      intersectCb?.([{ isIntersecting: true, intersectionRatio: 1 }]);
      await new Promise((r) => setTimeout(r, 15));

      // Queue setState while frame is loading (before ready arrives)
      watch.setState({ stepId: "step-2", params: { angleDeg: 53.1, projectedVariance: 4.88 }, progress: 0.295 });
      expect(store.get(visualId)?.state.stepId).toBe("step-2");

      // Now frame sends ready with initial step-1 state -> must NOT clobber queued step-2!
      releaseReady?.();
      await new Promise((r) => setTimeout(r, 15));

      expect(seenStates).toHaveLength(0);
      expect(store.get(visualId)?.state.stepId).toBe("step-2");
      expect(store.get(visualId)?.state.params?.angleDeg).toBe(53.1);
      const flushed = sentCommands.find((c) => c.type === "state");
      expect(flushed?.state?.stepId).toBe("step-2");

      watch.dispose();
    } finally {
      box.remove();
      document.createElement = origCreate;
      (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = origIntersection;
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = origResize;
      window.matchMedia = origMatchMedia;
    }
  });
});
