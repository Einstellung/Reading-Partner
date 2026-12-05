import { describe, expect, test } from "bun:test";
import type { FrameMeasure } from "../../../src/visuals/contract";
import { checkMeasures, planProbe } from "../../../src/visuals/precheck/probe";

const viewport = { width: 320, height: 240, theme: "dark" } as const;
const painted = { label: "initial", fingerprint: "unchanged", painted: true, nonFinite: 0, items: [] } satisfies FrameMeasure;
const box = { x: 20, y: 20, width: 70, height: 18 };

describe("visual probe plan", () => {
  test("samples bounded times, step boundaries, midpoints, and controls deterministically", () => {
    const probe = {
      seek: true,
      steps: [0.75, 0.25, 0.25, 0, 1],
      controls: [{ selector: "#amount", values: [0, 100] }, { selector: "#next", click: true as const }],
    };
    const plan = planProbe(probe);
    expect(planProbe(probe)).toEqual(plan);
    expect(plan.actions[0]).toEqual({ kind: "measure", label: "initial" });
    expect(plan.actions.flatMap((action) => action.kind === "seek" ? [action.t] : []))
      .toEqual([0, 0.125, 0.25, 0.5, 0.75, 0.875, 1, 0]);
    expect(plan.actions.filter((action) => action.kind === "input")).toEqual([
      { kind: "input", selector: "#amount", value: 0 }, { kind: "input", selector: "#amount", value: 100 },
    ]);
    expect(plan.actions).toContainEqual({ kind: "click", selector: "#next" });
  });

  test("samples a plain frame without requiring visible changes", () => {
    const { actions, changes } = planProbe();
    expect(actions.flatMap((action) => action.kind === "seek" ? [action.t] : [])).toEqual([0, 0.5, 1]);
    expect(changes).toEqual([]);
    expect(planProbe({ seek: false }).actions).toEqual([{ kind: "measure", label: "initial" }]);
  });
});

describe("visual measure diagnostics", () => {
  test("identifies empty frames, non-finite numbers, safe area and small text", () => {
    const sample: FrameMeasure = {
      ...painted,
      label: "t=0.5",
      painted: false,
      nonFinite: 2,
      items: [
        { id: "#broken", kind: "mark", line: 7, rect: { ...box, y: NaN } },
        { id: "#left", kind: "text", line: 12, fontSize: 14, rect: { ...box, x: 10 } },
        { id: "#bottom", kind: "mark", rect: { ...box, y: 220 } },
        { id: "#size", kind: "control", line: 16, fontSize: 12, rect: { ...box, y: 100 } },
        { id: "#limit", kind: "text", fontSize: 14, rect: { x: 16, y: 60, width: 10, height: 12 } },
      ],
    };
    const issues = checkMeasures(viewport, [sample]);
    expect(issues).toMatchObject([
      { code: "empty-frame", at: "t=0.5", viewport: { width: 320, theme: "dark" } },
      { code: "non-finite", message: "The frame used 2 non-finite drawing value(s)." },
      { code: "non-finite", element: "#broken", line: 7 },
      { code: "out-of-bounds", element: "#left", line: 12, rect: { x: 10 }, overflow: 6 },
      { code: "out-of-bounds", element: "#bottom", rect: { y: 220 }, overflow: 14 },
      { code: "out-of-bounds", element: "#size", message: "Use at least 14 CSS px text. This item is 12 CSS px." },
    ]);
  });

  test("reports significant intersections between readable items of the same kind", () => {
    const sample: FrameMeasure = { ...painted, items: [
      { id: "#a", kind: "text", rect: box },
      { id: "#b", kind: "text", rect: { ...box, x: 50, y: 25 } },
      { id: "#cross-kind", kind: "control", rect: box },
      { id: "#grid", kind: "text", allowOverlap: true, rect: box },
      { id: "#touching", kind: "text", rect: { ...box, x: 119, y: 25 } },
    ] };
    expect(checkMeasures(viewport, [sample, { ...sample, label: "t=1" }])).toMatchObject([
      { code: "overlap", element: "#a", at: "initial", rect: { x: 50, y: 25, width: 40, height: 13 } },
    ]);
  });

  test("detects a stuck seek or control while allowing a timeline with static segments", () => {
    const plan = planProbe({ seek: true, controls: [{ selector: "#step", click: true }] });
    const samples = plan.actions.flatMap((action) => action.kind === "measure" ? [{ ...painted, label: action.label }] : []);
    expect(checkMeasures(viewport, samples, plan.changes)).toMatchObject([
      { code: "no-visible-change", at: "t=1" }, { code: "no-visible-change", element: "#step" },
    ]);
    const changed = samples.map((sample) => sample.label === "t=0.5" || sample.label.endsWith("after click")
      ? { ...sample, fingerprint: "changed" }
      : sample);
    expect(checkMeasures(viewport, changed, plan.changes)).toEqual([]);
  });
});
