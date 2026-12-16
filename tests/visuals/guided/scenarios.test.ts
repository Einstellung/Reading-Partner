import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseVisualBody } from "../../../src/visuals/body";
import {
  VISUAL_CODE_MAX_BYTES,
  VISUAL_DATA_MAX_BYTES,
  VISUAL_LIBRARIES,
  type VisualSemanticState,
  type VisualStateSource,
  type VisualViewport,
} from "../../../src/visuals/contract";
import {
  buildExperimentVisualBody,
  computeProjectedVariance,
  GUIDED_EXPERIMENTS,
} from "../../../src/visuals/guided";
import { VARIANCE_DATA } from "../../../src/visuals/guided/variance";
import { VISUAL_EXPERIMENT_SCENARIOS } from "../../../src/visuals/guided/experiments";
import { useDom } from "../../support/dom";

const { cleanup } = await useDom();
afterEach(cleanup);

const VIEWPORT: VisualViewport = {
  width: 680,
  height: 425,
  pixelRatio: 2,
  theme: "light",
  reducedMotion: false,
  colors: { bg: "#ffffff", fg: "#111111", muted: "#666666", line: "#dddddd", accent: "#007755" },
};

function instantiateMount(code: string) {
  return new Function(`${code}\nreturn mount;`)() as (opts: {
    root: HTMLElement;
    data: unknown;
    libs: Record<string, unknown>;
    viewport: VisualViewport;
    initialState?: VisualSemanticState;
    reportState: (state: VisualSemanticState, source?: VisualStateSource) => void;
  }) => {
    resize?(v: VisualViewport): void;
    seek?(t: number): void;
    setState?(s: VisualSemanticState): void;
    getState?(): VisualSemanticState;
    dispose?(): void;
  };
}

describe("Top 3 curated guided experiment scenarios", () => {
  test("all 3 scenarios satisfy contract size caps, parseVisualBody, and provide 3 comparison arms", () => {
    expect(GUIDED_EXPERIMENTS.map((s) => s.id)).toEqual([
      "ruler-to-2d-basis",
      "projected-vs-total-variance",
      "pca-object-roles",
    ]);
    expect(VISUAL_EXPERIMENT_SCENARIOS).toHaveLength(3);

    const encoder = new TextEncoder();
    for (const [index, scenario] of GUIDED_EXPERIMENTS.entries()) {
      expect(encoder.encode(scenario.guidedVisual.code).length).toBeLessThanOrEqual(VISUAL_CODE_MAX_BYTES);
      expect(encoder.encode(JSON.stringify(scenario.guidedVisual.data)).length).toBeLessThanOrEqual(VISUAL_DATA_MAX_BYTES);
      expect(scenario.guidedVisual.libraries.every((lib) => VISUAL_LIBRARIES.includes(lib))).toBe(true);
      expect(scenario.guidedVisual.steps?.length ?? 0).toBeGreaterThanOrEqual(4);
      expect(scenario.interactiveVisual.steps).toBeUndefined();
      expect(scenario.improvedText.length).toBeGreaterThan(80);

      const interactiveBody = buildExperimentVisualBody(scenario, "interactive", `v-${String(index + 1).repeat(32)}`);
      const guidedBody = buildExperimentVisualBody(scenario, "guided", `v-${String(index + 4).repeat(32)}`);
      expect(parseVisualBody(interactiveBody)).not.toBeNull();
      expect(parseVisualBody(guidedBody)).not.toBeNull();
    }
  });

  test("Scenario A (1D尺子 → 2D换基): runs interactively, shows AT=TA boundary, and persists state on remount", () => {
    const scenario = GUIDED_EXPERIMENTS[0];
    const mount = instantiateMount(scenario.guidedVisual.code);
    const root = document.createElement("div");
    document.body.append(root);
    const events: Array<{ state: VisualSemanticState; source: VisualStateSource }> = [];
    const hooks = mount({
      root,
      data: scenario.guidedVisual.data,
      libs: {},
      viewport: VIEWPORT,
      reportState: (state, source = "program") => events.push({ state, source }),
    });

    expect(root.textContent).toContain("1D 双尺子");
    expect(root.textContent).toContain("1.5");

    // Click 2D boundary mode (AT = TA)
    const commuteBtn = root.querySelector("#mode-2d-commute") as HTMLButtonElement;
    expect(commuteBtn).not.toBeNull();
    commuteBtn.click();

    const userEvents = events.filter((e) => e.source === "user");
    const lastUser = userEvents[userEvents.length - 1];
    expect(lastUser?.state.params?.mode).toBe("2d-commute");
    expect(lastUser?.state.params?.commutes).toBe(true);
    expect(root.textContent).toContain("AT = TA");
    expect(root.textContent).toContain("T = 3I");

    // Simulate offscreen unmount & remount with persisted state
    const persisted = hooks.getState?.();
    hooks.dispose?.();
    const root2 = document.createElement("div");
    document.body.append(root2);
    const hooks2 = mount({
      root: root2,
      data: scenario.guidedVisual.data,
      libs: {},
      viewport: VIEWPORT,
      initialState: persisted,
      reportState: () => {},
    });
    expect(hooks2.getState?.()?.params?.mode).toBe("2d-commute");
    expect(root2.textContent).toContain("AT = TA");
    hooks2.dispose?.();
  });

  test("Scenario B (投影方差 vs 总方差): separates single-direction 4.88 from invariant Tr(Σ)=12", () => {
    // Verify exact point cloud sample covariance = diag(10, 2)
    const pts = VARIANCE_DATA.points;
    const meanX = pts.reduce((sum, [x]) => sum + x, 0) / pts.length;
    const meanY = pts.reduce((sum, [, y]) => sum + y, 0) / pts.length;
    const varX = pts.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0) / pts.length;
    const varY = pts.reduce((sum, [, y]) => sum + (y - meanY) ** 2, 0) / pts.length;
    const covXY = pts.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0) / pts.length;
    expect(Math.abs(meanX)).toBeLessThan(1e-3);
    expect(Math.abs(meanY)).toBeLessThan(1e-3);
    expect(varX).toBeCloseTo(10, 2);
    expect(varY).toBeCloseTo(2, 2);
    expect(Math.abs(covXY)).toBeLessThan(1e-3);

    // Exact 3-4-5 angle (~53.13°) yields 4.88 projected variance and 7.12 orthogonal -> total 12
    const at53 = computeProjectedVariance(10, 2, 53.13);
    expect(at53.projected).toBe(4.88);
    expect(at53.orthogonal).toBe(7.12);
    expect(at53.total).toBe(12);

    // Total variance invariant across all angles
    for (const deg of [0, 15, 30, 45, 53.13, 72, 90, 127, 180]) {
      expect(computeProjectedVariance(10, 2, deg).total).toBe(12);
    }

    // Mount and drag slider to 53.13°
    const scenario = GUIDED_EXPERIMENTS[1];
    const mount = instantiateMount(scenario.guidedVisual.code);
    const root = document.createElement("div");
    document.body.append(root);
    const events: Array<{ state: VisualSemanticState; source: VisualStateSource }> = [];
    const hooks = mount({
      root,
      data: scenario.guidedVisual.data,
      libs: {},
      viewport: VIEWPORT,
      reportState: (state, source = "program") => events.push({ state, source }),
    });

    const slider = root.querySelector("#angle-slider") as HTMLInputElement;
    slider.value = "53.13";
    slider.dispatchEvent(new Event("input", { bubbles: true }));

    const userEvents = events.filter((e) => e.source === "user");
    const userEvent = userEvents[userEvents.length - 1];
    expect(userEvent?.state.params?.projectedVariance).toBe(4.88);
    expect(userEvent?.state.params?.orthogonalVariance).toBe(7.12);
    expect(userEvent?.state.params?.totalVariance).toBe(12);
    expect(root.textContent).toContain("4.88");
    expect(root.textContent).toContain("12.00");
    hooks.dispose?.();
  });

  test("Scenario C (PCA 的 X, Σ, U, Λ, Z): keeps all 5 roles visible simultaneously and verifies U=I transfer check", () => {
    const scenario = GUIDED_EXPERIMENTS[2];
    const mount = instantiateMount(scenario.guidedVisual.code);
    const root = document.createElement("div");
    document.body.append(root);
    const events: Array<{ state: VisualSemanticState; source: VisualStateSource }> = [];
    const hooks = mount({
      root,
      data: scenario.guidedVisual.data,
      libs: {},
      viewport: VIEWPORT,
      reportState: (state, source = "program") => events.push({ state, source }),
    });

    // All 5 objects simultaneously on screen
    for (const symbol of ["X", "Σ", "U", "Λ", "Z"]) {
      expect(root.textContent).toContain(symbol);
    }

    // Toggle to U=I transfer check preset: (3,1) stays (3,1), not (27,1)
    const presetBtn = root.querySelector("#pca-preset") as HTMLButtonElement;
    presetBtn.click();

    const userEvents = events.filter((e) => e.source === "user");
    const userEvent = userEvents[userEvents.length - 1];
    expect(userEvent?.state.params?.preset).toBe("aligned");
    expect(userEvent?.state.params?.outputPoint).toBe("(3, 1)");
    expect(userEvent?.state.params?.wrongSigmaPoint).toBe("(27, 1)");
    expect(root.textContent).toContain("xU=(3, 1)");
    expect(root.textContent).toContain("xΣ≠(27, 1)");
    hooks.dispose?.();
  });

  test("demo visuals scenario threads.json includes all 3 guided experiments and comparison arms", () => {
    const raw = readFileSync(join(process.cwd(), "src/demo/scenarios/visuals/threads.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      "frankenstein.epub": {
        book: Array<{ visuals?: Array<{ spec: { caption: string; steps?: unknown[] } }> }>;
        marks: Record<string, Array<{ text: string; visuals?: Array<{ spec: { steps?: unknown[] } }> }>>;
      };
    };

    const bookVisuals = parsed["frankenstein.epub"].book.flatMap((m) => m.visuals ?? []);
    const guidedCount = bookVisuals.filter((v) => Array.isArray(v.spec.steps) && v.spec.steps.length >= 4).length;
    expect(guidedCount).toBe(3);

    const markMsgs = Object.values(parsed["frankenstein.epub"].marks)[0];
    expect(markMsgs.length).toBe(12); // 3 experiments * (user + text + interactive + guided)

    const expRaw = readFileSync(join(process.cwd(), "src/demo/scenarios/visuals/experiments.json"), "utf8");
    const expParsed = JSON.parse(expRaw) as Array<{ id: string; arms: { text: unknown; interactive: unknown; guided: unknown } }>;
    expect(expParsed.map((e) => e.id)).toEqual([
      "ruler-to-2d-basis",
      "projected-vs-total-variance",
      "pca-object-roles",
    ]);
  });
});
