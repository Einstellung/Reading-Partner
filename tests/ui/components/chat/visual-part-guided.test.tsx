import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { visualStateStore } from "../../../../src/visuals/frame/state-store";
import {
  buildExperimentVisualBody,
  createTimedCaptionDriver,
  GUIDED_EXPERIMENTS,
} from "../../../../src/visuals/guided";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();

afterEach(() => {
  cleanup();
  visualStateStore.clear();
});

const { default: VisualPart } = await import("../../../../src/ui/components/chat/VisualPart");

describe("VisualPart guided walkthrough UI", () => {
  test("renders walkthrough controls, advances steps, and pauses cleanly on 问这一步 without losing state", async () => {
    const scenario = GUIDED_EXPERIMENTS[1]; // 投影方差 vs 总方差
    const body = buildExperimentVisualBody(scenario, "guided", `v-${"2".repeat(32)}`);
    const asked: string[] = [];

    const clockTasks: Array<() => void> = [];
    const driver = createTimedCaptionDriver({
      durationForStep: () => 500,
      setTimer: (fn) => {
        clockTasks.push(fn);
        return clockTasks.length as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: () => {
        clockTasks.length = 0;
      },
    });

    const screen = render(
      createElement(VisualPart, {
        body,
        speechDriver: driver,
        onAskStep: (q) => asked.push(q),
      }),
    );

    const playBtn = screen.getByRole("button", { name: "Walk me through" });
    expect(playBtn).toBeTruthy();
    expect(screen.getByText(/1 \/ 4/)).toBeTruthy();

    // Start guided walkthrough
    fireEvent.click(playBtn);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();

    // Jump to step 2 (53.1° -> 4.88)
    const step2Tab = screen.getByRole("tab", { name: /2\. 单方向投影方差变化/ });
    fireEvent.click(step2Tab);
    expect(screen.getByText(/2 \/ 4/)).toBeTruthy();
    expect(screen.getAllByText(/4\.88/).length).toBeGreaterThanOrEqual(2);

    // State is persisted in shared visualStateStore
    const stored = visualStateStore.get(body.id);
    expect(stored?.state.stepId).toBe("rotate-projected");
    expect(stored?.state.params?.projectedVariance).toBe(4.88);
    expect(stored?.state.params?.totalVariance).toBe(12);

    // Ask about current step pauses walkthrough and keeps state intact
    const askBtn = screen.getByRole("button", { name: "Ask this step" });
    fireEvent.click(askBtn);

    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("单方向投影方差变化");
    expect(asked[0]).toContain("projectedVariance=4.88");
    expect(visualStateStore.get(body.id)?.state.stepId).toBe("rotate-projected");
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });

  test("omits walkthrough chrome for non-stepped interactive visuals", () => {
    const scenario = GUIDED_EXPERIMENTS[0];
    const body = buildExperimentVisualBody(scenario, "interactive", `v-${"9".repeat(32)}`);
    const screen = render(createElement(VisualPart, { body }));

    expect(screen.queryByRole("button", { name: "Walk me through" })).toBeNull();
    expect(screen.getByText(body.spec.caption)).toBeTruthy();
  });
});
