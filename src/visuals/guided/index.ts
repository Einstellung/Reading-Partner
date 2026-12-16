import { VISUAL_RUNTIME_VERSION, type VisualBody, type VisualSource, type VisualSpec } from "../contract";
import {
  PCA_ROLES_GUIDED_SPEC,
  PCA_ROLES_IMPROVED_TEXT,
  PCA_ROLES_INTERACTIVE_SPEC,
  PCA_ROLES_STEPS,
} from "./pca-roles";
import {
  RULER_BASIS_GUIDED_SPEC,
  RULER_BASIS_IMPROVED_TEXT,
  RULER_BASIS_INTERACTIVE_SPEC,
  RULER_BASIS_STEPS,
} from "./ruler-basis";
import {
  computeProjectedVariance,
  VARIANCE_GUIDED_SPEC,
  VARIANCE_IMPROVED_TEXT,
  VARIANCE_INTERACTIVE_SPEC,
  VARIANCE_STEPS,
} from "./variance";

export {
  computeProjectedVariance,
  PCA_ROLES_GUIDED_SPEC,
  PCA_ROLES_IMPROVED_TEXT,
  PCA_ROLES_INTERACTIVE_SPEC,
  PCA_ROLES_STEPS,
  RULER_BASIS_GUIDED_SPEC,
  RULER_BASIS_IMPROVED_TEXT,
  RULER_BASIS_INTERACTIVE_SPEC,
  RULER_BASIS_STEPS,
  VARIANCE_GUIDED_SPEC,
  VARIANCE_IMPROVED_TEXT,
  VARIANCE_INTERACTIVE_SPEC,
  VARIANCE_STEPS,
};

export * from "./walkthrough";

export type GuidedExperimentId =
  | "ruler-to-2d-basis"
  | "projected-vs-total-variance"
  | "pca-object-roles";

export interface GuidedExperimentScenario {
  id: GuidedExperimentId;
  title: string;
  verificationGoal: string;
  misconception: string;
  invariant: string;
  transferCheck: {
    question: string;
    expectedReasoning: string;
  };
  /** Presentation arm 1: improved prose using the same math model. */
  improvedText: string;
  /** Presentation arm 2: annotated interactive diagram without guided narration. */
  interactiveVisual: VisualSpec;
  /** Presentation arm 3: same diagram with structured voice/step walkthrough. */
  guidedVisual: VisualSpec;
  sources: VisualSource[];
}

export const GUIDED_EXPERIMENTS: readonly GuidedExperimentScenario[] = [
  {
    id: "ruler-to-2d-basis",
    title: "1D 尺子 → 2D 换基（T_A = A⁻¹TA）",
    verificationGoal: "验证低维双尺子常识能否顺利桥接回二维换基公式，并明确边界条件 AT = TA。",
    misconception: "认为对变换换基只需左乘 A⁻¹（即 A⁻¹T），或误以为高维永远无法抵消。",
    invariant: "物理木棍与空间向量的真实变换动作保持不变，变化的只是新基下的坐标读数。",
    transferCheck: {
      question: "在二维斜基 A 下，如果物理变换是把空间所有方向统一放大 3 倍（T = 3I），换基后的矩阵 T_A 会变吗？",
      expectedReasoning: "不会变，因为 AT = TA（A·3I = 3I·A），所以 A⁻¹(3I)A = 3I；只有不同方向伸缩不同导致 AT ≠ TA 时，换基后的矩阵才会改变。",
    },
    improvedText: RULER_BASIS_IMPROVED_TEXT,
    interactiveVisual: RULER_BASIS_INTERACTIVE_SPEC,
    guidedVisual: RULER_BASIS_GUIDED_SPEC,
    sources: [{ ref: "vs-11111111111111111111111111111111", label: "示例 · 1D双尺子与2D斜基换基" }],
  },
  {
    id: "projected-vs-total-variance",
    title: "投影方差 vs 总方差（Tr(Σ) 守恒）",
    verificationGoal: "验证读者能否明确区分随角度变化的单方向投影方差 uᵀΣu 与正交换基下守恒的总方差 Tr(Σ)。",
    misconception: "把旋转方向后读出的单方向投影方差（如 53.1° 时的 4.88）误当成总方差。",
    invariant: "点云位置固定，总方差 Tr(Σ) = uᵀΣu + u⊥ᵀΣu⊥ = λ₁ + λ₂ = 12 严格不变。",
    transferCheck: {
      question: "当投影轴转到 53.1° 时，u 方向读出 4.88。这说明点云的总方差变小了吗？",
      expectedReasoning: "没有。4.88 只是单方向 u 的投影方差，正交方向 u⊥ 同步升到 7.12，两者相加仍是总方差 Tr(Σ) = 10 + 2 = 12。",
    },
    improvedText: VARIANCE_IMPROVED_TEXT,
    interactiveVisual: VARIANCE_INTERACTIVE_SPEC,
    guidedVisual: VARIANCE_GUIDED_SPEC,
    sources: [{ ref: "vs-22222222222222222222222222222222", label: "示例 · 特征值 10 与 2 的二维点云" }],
  },
  {
    id: "pca-object-roles",
    title: "PCA 的 X, Σ, U, Λ, Z 对象分工",
    verificationGoal: "验证同屏关系图与分步高亮能否帮读者区分协方差矩阵 Σ 与正交换基矩阵 U 的职责。",
    misconception: "混淆协方差矩阵 Σ 与用于换坐标的正交特征向量矩阵 U，误用 Σ 直接乘原始数据 X。",
    invariant: "两条核心路线同屏固定：找尺子 X → Σ → U（伴随方差 Λ），量数据 XU = Z。",
    transferCheck: {
      question: "如果 Σ = diag(9, 1) 且原坐标轴已经是主方向（U = I），点 (3, 1) 换完坐标后是 (3, 1) 还是 (27, 1)？",
      expectedReasoning: "依然是 (3, 1)，因为换坐标用的是 Z = XU = (3, 1)·I，而不是拿协方差矩阵 Σ 去乘数据。",
    },
    improvedText: PCA_ROLES_IMPROVED_TEXT,
    interactiveVisual: PCA_ROLES_INTERACTIVE_SPEC,
    guidedVisual: PCA_ROLES_GUIDED_SPEC,
    sources: [{ ref: "vs-33333333333333333333333333333333", label: "示例 · PCA 对象关系与 U=I 检验" }],
  },
];

export function getGuidedExperiment(id: GuidedExperimentId): GuidedExperimentScenario {
  const found = GUIDED_EXPERIMENTS.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown guided experiment: ${id}`);
  return found;
}

/** Build a valid VisualBody (parseVisualBody-compatible) for either the interactive or guided arm. */
export function buildExperimentVisualBody(
  scenario: GuidedExperimentScenario,
  arm: "interactive" | "guided",
  bodyId: string,
): VisualBody {
  const spec = arm === "guided" ? scenario.guidedVisual : scenario.interactiveVisual;
  const source = scenario.sources[0];
  return {
    runtime: VISUAL_RUNTIME_VERSION,
    id: bodyId,
    spec: {
      ...spec,
      data: [{ ref: source.ref, label: source.label, value: spec.data }],
    },
    sources: scenario.sources,
    libVersions: {},
  };
}
