import type { VisualBody } from "../contract";
import {
  buildExperimentVisualBody,
  GUIDED_EXPERIMENTS,
  type GuidedExperimentId,
  type GuidedExperimentScenario,
} from "./index";

export type ExperimentArm = "text" | "interactive" | "guided";

export interface ExperimentArmMessage {
  role: "user" | "ai";
  text: string;
  minutesAgo: number;
  visuals?: Omit<VisualBody, "id">[];
}

export interface SideBySideExperimentView {
  id: GuidedExperimentId;
  title: string;
  verificationGoal: string;
  misconception: string;
  invariant: string;
  transferCheck: GuidedExperimentScenario["transferCheck"];
  arms: {
    text: { label: string; messages: ExperimentArmMessage[] };
    interactive: { label: string; messages: ExperimentArmMessage[] };
    guided: { label: string; messages: ExperimentArmMessage[] };
  };
}

const USER_PROMPTS: Record<GuidedExperimentId, string> = {
  "ruler-to-2d-basis": "为什么相似变换 T_A = A⁻¹TA 左右两边都要乘？一维不是抵消了吗，二维为什么不行？",
  "projected-vs-total-variance": "我把投影方向转到 53° 时方差变成 4.88，为什么书上说总方差换基不变？",
  "pca-object-roles": "PCA 里的 X、Σ、U、Λ、Z 我总混在一起，换坐标到底是乘 Σ 还是乘 U？",
};

const ARM_BODY_IDS: Record<GuidedExperimentId, { interactive: string; guided: string }> = {
  "ruler-to-2d-basis": {
    interactive: "v-10000000000000000000000000000001",
    guided: "v-10000000000000000000000000000002",
  },
  "projected-vs-total-variance": {
    interactive: "v-20000000000000000000000000000001",
    guided: "v-20000000000000000000000000000002",
  },
  "pca-object-roles": {
    interactive: "v-30000000000000000000000000000001",
    guided: "v-30000000000000000000000000000002",
  },
};

function toScenarioVisual(scenario: GuidedExperimentScenario, arm: "interactive" | "guided") {
  const { id: _id, ...rest } = buildExperimentVisualBody(scenario, arm, ARM_BODY_IDS[scenario.id][arm]);
  return rest;
}

/**
 * All 3 Astra Max Top 3 reference experiments formatted for side-by-side comparison:
 *   1. Improved text-only explanation
 *   2. Annotated interactive diagram (same math model, no walkthrough)
 *   3. Guided step + voice walkthrough on the exact same diagram
 */
export const VISUAL_EXPERIMENT_SCENARIOS: readonly SideBySideExperimentView[] = GUIDED_EXPERIMENTS.map(
  (scenario, idx) => {
    const baseMinutes = 30 - idx * 8;
    const prompt = USER_PROMPTS[scenario.id];
    return {
      id: scenario.id,
      title: scenario.title,
      verificationGoal: scenario.verificationGoal,
      misconception: scenario.misconception,
      invariant: scenario.invariant,
      transferCheck: scenario.transferCheck,
      arms: {
        text: {
          label: "改进纯文字",
          messages: [
            { role: "user", text: prompt, minutesAgo: baseMinutes },
            { role: "ai", text: scenario.improvedText, minutesAgo: baseMinutes - 1 },
          ],
        },
        interactive: {
          label: "同屏交互图",
          messages: [
            { role: "user", text: prompt, minutesAgo: baseMinutes },
            {
              role: "ai",
              text: scenario.improvedText,
              minutesAgo: baseMinutes - 1,
              visuals: [toScenarioVisual(scenario, "interactive")],
            },
          ],
        },
        guided: {
          label: "语音/分步导览图",
          messages: [
            { role: "user", text: prompt, minutesAgo: baseMinutes },
            {
              role: "ai",
              text: `${scenario.improvedText}\n\n点图下方「**带我走一遍**」可以按步骤高亮讲解，拖动或点击图中控件会立即暂停讲解并保留你的状态。`,
              minutesAgo: baseMinutes - 1,
              visuals: [toScenarioVisual(scenario, "guided")],
            },
          ],
        },
      },
    };
  },
);

export function getVisualExperiment(id: GuidedExperimentId): SideBySideExperimentView {
  const found = VISUAL_EXPERIMENT_SCENARIOS.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown visual experiment: ${id}`);
  return found;
}
