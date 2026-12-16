import { describe, expect, test } from "bun:test";
import type { VisualGuidedStep, VisualSemanticState } from "../../../src/visuals/contract";
import {
  createDefaultGuidedSpeechDriver,
  createGuidedWalkthrough,
  createTimedCaptionDriver,
  estimateCaptionDurationMs,
  targetStateForStep,
  type GuidedSpeechDriver,
} from "../../../src/visuals/guided/walkthrough";

const STEPS: VisualGuidedStep[] = [
  {
    id: "step-a",
    title: "第一步",
    narration: "先看静止点云。",
    seek: 0,
    highlight: "点云",
    state: { params: { angleDeg: 0 } },
    takeaway: "点云保持不动。",
  },
  {
    id: "step-b",
    title: "第二步",
    narration: "旋转到 53.1 度，单方向投影方差为 4.88。",
    seek: 0.3,
    highlight: "投影方差条",
    state: { params: { angleDeg: 53.1, projectedVariance: 4.88 } },
    takeaway: "4.88 是单方向投影方差。",
  },
  {
    id: "step-c",
    title: "第三步",
    narration: "总方差 Tr(Σ) 始终等于 12。",
    seek: 0.5,
    highlight: "总方差条",
    state: { params: { angleDeg: 90, totalVariance: 12 } },
    takeaway: "总方差在正交换基下守恒。",
  },
];

function createManualClock() {
  let nextId = 1;
  const tasks = new Map<number, () => void>();
  return {
    setTimer(fn: () => void, _ms: number) {
      const id = nextId++;
      tasks.set(id, fn);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer(handle: ReturnType<typeof setTimeout>) {
      tasks.delete(handle as unknown as number);
    },
    fireNext() {
      const first = tasks.entries().next().value;
      if (!first) return false;
      tasks.delete(first[0]);
      first[1]();
      return true;
    },
    pendingCount: () => tasks.size,
  };
}

describe("guided walkthrough controller", () => {
  test("steps through all steps with timed caption fallback and restarts after finish", async () => {
    const clock = createManualClock();
    const applied: Array<{ id: string; state: VisualSemanticState }> = [];
    const driver = createTimedCaptionDriver({
      durationForStep: () => 1000,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    const controller = createGuidedWalkthrough({
      steps: STEPS,
      speechDriver: driver,
      onApplyStep: (step, _idx, target) => applied.push({ id: step.id, state: target }),
    });

    expect(controller.getSnapshot().status).toBe("idle");
    expect(controller.getSnapshot().speechMode).toBe("captions");

    await controller.play();
    expect(controller.getSnapshot()).toMatchObject({ status: "playing", stepIndex: 0 });
    expect(applied.map((x) => x.id)).toEqual(["step-a"]);
    expect(applied[0].state).toMatchObject({ stepId: "step-a", progress: 0, highlight: "点云" });

    expect(clock.fireNext()).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ status: "playing", stepIndex: 1 });
    expect(applied.map((x) => x.id)).toEqual(["step-a", "step-b"]);

    expect(clock.fireNext()).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ status: "playing", stepIndex: 2 });

    expect(clock.fireNext()).toBe(true);
    expect(controller.getSnapshot().status).toBe("finished");
    expect(clock.pendingCount()).toBe(0);

    // Playing again after finish restarts at step 0
    await controller.play();
    expect(controller.getSnapshot()).toMatchObject({ status: "playing", stepIndex: 0 });
    await controller.dispose();
  });

  test("immediately pauses on manual user interaction without overwriting user state", async () => {
    const clock = createManualClock();
    const applied: string[] = [];
    const controller = createGuidedWalkthrough({
      steps: STEPS,
      speechDriver: createTimedCaptionDriver({
        durationForStep: () => 1000,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
      }),
      onApplyStep: (step) => applied.push(step.id),
    });

    await controller.play();
    expect(controller.getSnapshot().status).toBe("playing");
    expect(applied).toEqual(["step-a"]);

    // User manually drags slider while walkthrough is running
    controller.notifyUserInteraction({
      params: { angleDeg: 42, projectedVariance: 6.42 },
      selectedObject: "projected-bar",
    });

    expect(controller.getSnapshot()).toMatchObject({
      status: "paused",
      pauseReason: "user-interaction",
      stepIndex: 0,
    });
    // Must not overwrite user's dragged state with an extra onApplyStep call
    expect(applied).toEqual(["step-a"]);
    // Timer must be cancelled so walkthrough does not jump later
    expect(clock.pendingCount()).toBe(0);

    await controller.dispose();
  });

  test("askCurrentStep pauses playback cleanly and preserves current step", async () => {
    const clock = createManualClock();
    const controller = createGuidedWalkthrough({
      steps: STEPS,
      speechDriver: createTimedCaptionDriver({
        durationForStep: () => 1000,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
      }),
    });

    await controller.play(1);
    const asked = controller.askCurrentStep();
    expect(asked.step?.id).toBe("step-b");
    expect(asked.stepIndex).toBe(1);
    expect(controller.getSnapshot()).toMatchObject({
      status: "paused",
      pauseReason: "ask-step",
      stepIndex: 1,
    });
    expect(clock.pendingCount()).toBe(0);
    await controller.dispose();
  });

  test("navigation (next / prev / goTo) updates step state and clamps boundaries", async () => {
    const applied: string[] = [];
    const controller = createGuidedWalkthrough({
      steps: STEPS,
      speechDriver: createTimedCaptionDriver(),
      onApplyStep: (step) => applied.push(step.id),
    });

    await controller.next();
    expect(controller.getSnapshot().stepIndex).toBe(1);
    await controller.goTo(99);
    expect(controller.getSnapshot().stepIndex).toBe(2);
    await controller.prev();
    expect(controller.getSnapshot().stepIndex).toBe(1);
    expect(applied).toEqual(["step-b", "step-c", "step-b"]);
    await controller.dispose();
  });

  test("default speech driver gracefully falls back to timed captions outside Tauri", async () => {
    const clock = createManualClock();
    const seen: number[] = [];
    let finished = false;
    const fallback: GuidedSpeechDriver = createTimedCaptionDriver({
      durationForStep: () => 500,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    const driver = createDefaultGuidedSpeechDriver(fallback);
    expect(driver.mode).toBe("captions");

    await driver.start(STEPS, 0, {
      onStepStart: (idx) => seen.push(idx),
      onFinished: () => { finished = true; },
    });
    expect(seen).toEqual([0]);
    clock.fireNext();
    clock.fireNext();
    clock.fireNext();
    expect(seen).toEqual([0, 1, 2]);
    expect(finished).toBe(true);
    await driver.dispose();
  });

  test("helpers compute bounded caption durations and target states", () => {
    expect(estimateCaptionDurationMs("短句")).toBeGreaterThanOrEqual(2600);
    expect(estimateCaptionDurationMs("长".repeat(200))).toBeLessThanOrEqual(9000);
    const target = targetStateForStep(STEPS[1]);
    expect(target).toEqual({
      stepId: "step-b",
      progress: 0.3,
      highlight: "投影方差条",
      params: { angleDeg: 53.1, projectedVariance: 4.88 },
      observation: "4.88 是单方向投影方差。",
    });
  });
});
