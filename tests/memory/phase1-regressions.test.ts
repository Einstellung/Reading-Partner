// Phase 1 regression suite freezing Astra Max's 10 real AppData failure cases,
// token-budget caps (<= 1,500 reading / <= 300 non-reading), 99.2% observation
// blackout rescue, reading mark/page prioritization, and statement store
// concurrency. Run: bun test.

import { expect, test } from "bun:test";
import { estimateTextTokens } from "../../src/budget/estimate";
import {
  NON_READING_MEMORY_TOKEN_BUDGET,
  READING_MEMORY_TOKEN_BUDGET,
  dropCoveredObservations,
  memorySectionWithIds,
} from "../../src/memory/live/memory-section";
import { checkTextSemanticGuardrails } from "../../src/memory/observations/guardrails";
import {
  isClosingReference,
  isRetractedStuckPoint,
  isSelfResolvedStuckPoint,
  openStuckPoints,
} from "../../src/memory/observations/open-stuck";
import { buildObservationSnapshot } from "../../src/memory/observations/select";
import type { Observation } from "../../src/memory/observations/types";
import {
  formatStatementLine,
  readerStatementSection,
} from "../../src/memory/statements/section";
import { createStatementStore } from "../../src/memory/statements/store";
import type { Statement } from "../../src/memory/statements/types";
import type { Annotation } from "../../src/platform/app/reader-contract";
import {
  annotationPageMap,
  lectureObservationSnapshot,
  selectLectureObservations,
} from "../../src/reading/lecture/stuck";
import {
  observation as makeObs,
  statement as makeStmt,
} from "../support/memory-fixtures";

const BOOK_GENAI = "book-genai-foundations";
const BOOK_ACTINF = "book-active-inference";
const BOOK_LLM_A = "book-llm-scratch";
const BOOK_LLM_B = "book-llm-handson";

function mark(id: string, page: number): Annotation {
  return { id, type: "highlight", position: { pageIndex: page - 1 } } as unknown as Annotation;
}

// --- Case 1: m-1311b20d citing m-be83aa41 negatively must NOT close stuck point ---

test("Case 1 (m-1311b20d -> m-be83aa41): negative/still-stuck ID mention never closes stuck point", () => {
  const stdStuck = makeObs({
    id: "m-be83aa418ae54ab2",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "标准差本身与 n-1 自由度的直觉仍不清楚",
    body: "多轮追问标准差与 n-1 自由度，仍给不出复述，未验收。",
    created: "2026-10-10",
    updated: "2026-10-10",
  });
  const grpoUnderstoodLegacy = makeObs({
    id: "m-1311b20daa104231",
    type: "understood-concept",
    bookId: BOOK_GENAI,
    summary: "理解 GRPO 优势计算中的归一化",
    body: "读者能讲出 GRPO 优势计算为什么要除以组内标准差。\n同一节里纯统计量“标准差本身”他反而给不出复述，只报不懂（见 m-be83aa418ae54ab2）。",
    created: "2026-10-12",
    updated: "2026-10-12",
  });
  const grpoVerified = {
    ...grpoUnderstoodLegacy,
    id: "m-1311b20daa104232",
    mastery: "verified-transfer" as const,
  };

  expect(isClosingReference(grpoUnderstoodLegacy.body, stdStuck.id)).toBe(false);
  expect(openStuckPoints([stdStuck, grpoUnderstoodLegacy], BOOK_GENAI).map((o) => o.id)).toEqual([
    stdStuck.id,
  ]);
  // Even with verified-transfer on GRPO, the negative cross-reference must NOT close standard deviation.
  expect(openStuckPoints([stdStuck, grpoVerified], BOOK_GENAI).map((o) => o.id)).toEqual([
    stdStuck.id,
  ]);
  // Bare parenthetical cross-reference without resolution semantics also must NOT close.
  const bareCrossRef = makeObs({
    id: "m-1311b20daa104233",
    type: "understood-concept",
    bookId: BOOK_GENAI,
    body: "另一节提到方差定义（见 m-be83aa418ae54ab2）。",
    created: "2026-10-13",
    updated: "2026-10-13",
  });
  expect(openStuckPoints([stdStuck, bareCrossRef], BOOK_GENAI).map((o) => o.id)).toEqual([
    stdStuck.id,
  ]);
});

// --- Case 2: m-6b39747e self-explained covariance symmetry exits open stuck points ---

test("Case 2 (m-6b39747e): self-resolved stuck point exits default re-explanation, while partial stays open", () => {
  const resolvedSym = makeObs({
    id: "m-6b39747e712442d2",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "已理解协方差矩阵 Σ 为什么是对称的。",
    body: "读者自己解释了若干向量与自身转置的外积求和自然形成对称矩阵。",
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  const partialStillOpen = makeObs({
    id: "m-6b39747e712442d3",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "已理解主干，但仍不懂矩阵维度对齐",
    body: "未验收。",
    created: "2026-12-10",
    updated: "2026-12-10",
  });

  expect(isSelfResolvedStuckPoint(resolvedSym)).toBe(true);
  expect(isSelfResolvedStuckPoint(partialStillOpen)).toBe(false);
  expect(openStuckPoints([resolvedSym, partialStillOpen], BOOK_GENAI).map((o) => o.id)).toEqual([
    partialStillOpen.id,
  ]);
});

// --- Case 3: m-93abb6b6 AI misidentified formula invalidated in stuck points & profile ---

test("Case 3 (m-93abb6b6): AI-retracted stuck point exits open stuck points and sole-evidence profile", () => {
  const retracted = makeObs({
    id: "m-93abb6b6f22f452f",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "更正：多理论加权公式不是他的卡点，是我把他问的公式认错了。",
    body: "该公式并不属于读者的问题，是助手看错了对应公式。",
    created: "2026-11-05",
    updated: "2026-11-05",
  });
  const taintedProfile = makeStmt({
    id: "s-78c28c368e524b64",
    kind: "profile",
    author: "dream",
    text: "经常整段公式报不懂",
    evidence: [retracted.id],
    lastSupported: "2026-11-05",
  });
  const cleanProfile = makeStmt({
    id: "s-aa9b5b257f5e4e62",
    kind: "profile",
    author: "reader",
    text: "希望先用人话解释，不要上来直接举例",
    evidence: ["t-1@thread-1:1700000000000"],
    lastSupported: "2026-12-12",
  });

  expect(isRetractedStuckPoint(retracted)).toBe(true);
  expect(openStuckPoints([retracted], BOOK_GENAI)).toEqual([]);

  const res = memorySectionWithIds({
    statements: [taintedProfile, cleanProfile],
    anchor: {
      observations: [retracted],
      bookId: BOOK_GENAI,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(res.text).not.toContain(retracted.id);
  expect(res.text).not.toContain(taintedProfile.id);
  expect(res.text).toContain(cleanProfile.id);
});

// --- Case 4: s-83b02749 & m-d8931ca7 similarity transform with commutativity boundary ---

test("Case 4 (s-83b02749 / m-d8931ca7): profile coverage never hides similarity-transform stuck point and preserves AT = TA boundary", () => {
  const simStuck = makeObs({
    id: "m-d8931ca758b04d99",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "对 A⁻¹TA 三步转换顺序与为何右边不能少 A 存在疑问",
    body: "读者在问为什么换基之后左右都要乘矩阵。",
    analogy: "一维双尺子：输入和输出都需要换算单位",
    analogyBoundary: "高维当且仅当 AT = TA 时 A⁻¹TA = T（例如 T = 3I 仍可约掉）",
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  const broadProfile = makeStmt({
    id: "s-581b91c6ac9b474f",
    kind: "profile",
    author: "dream",
    text: "经常混淆工序与产物、方向和先后",
    evidence: [simStuck.id],
    lastSupported: "2026-12-11",
  });
  const boundedKnown = makeStmt({
    id: "s-83b02749c179405b",
    kind: "known",
    author: "reader",
    text: "一维双尺子直觉说明相似变换输入输出都要换基",
    boundary: "高维当且仅当 AT = TA 时 A⁻¹TA = T（例如 T = 3I）",
    evidence: ["t-1329390b12484cbb@thread-1:1700000000000"],
    lastSupported: "2026-12-12",
  });

  // Over-broad phrasing ("高维抵消不了") is still caught by semantic guardrail.
  expect(checkTextSemanticGuardrails("一维刚好约掉只是特例，高维抵消不了").length).toBeGreaterThan(0);

  const snapshot = lectureObservationSnapshot([{ observation: simStuck, thisBook: true }]);
  const res = memorySectionWithIds({
    statements: [broadProfile, boundedKnown],
    anchor: {
      observations: [simStuck],
      bookId: BOOK_GENAI,
      observationSnapshot: snapshot,
    },
    hasObservationTools: true,
  });

  // Profile statement MUST NOT hide m-d8931ca758b04d99.
  expect(res.text).toContain(simStuck.id);
  expect(res.text).toContain("AT = TA");
  // Zero duplicate IDs across blocks.
  expect(new Set(res.shown).size).toBe(res.shown.length);
});

// --- Case 5: s-d053b5c1 likelihood misconception recalled with explicit caution, never dumped globally ---

test("Case 5 (s-d053b5c1): likelihood misconception is excluded on unrelated turns and tagged when relevant", () => {
  const likelihoodMisconception = makeStmt({
    id: "s-d053b5c1f4c94fd9",
    kind: "known",
    author: "reader",
    text: "把似然理解为看到现象后推测原因的概率",
    evidence: ["t-1@thread-bayes:1700000000000"],
    lastSupported: "2026-11-20",
  });
  const pref = makeStmt({
    id: "s-pref-1",
    kind: "profile",
    author: "reader",
    text: "希望先用人话解释，不要上来直接举例",
    evidence: ["t-2@thread-1:1700000000000"],
    lastSupported: "2026-12-12",
  });

  // Unrelated PCA turn: misconception is NOT injected at all.
  const pcaTurn = memorySectionWithIds({
    statements: [pref, likelihoodMisconception],
    anchor: {
      observations: [
        makeObs({
          id: "m-pca-1",
          type: "stuck-point",
          bookId: BOOK_GENAI,
          summary: "PCA 协方差矩阵与特征向量",
        }),
      ],
      bookId: BOOK_GENAI,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(pcaTurn.text).not.toContain(likelihoodMisconception.id);

  // Relevant Bayes / likelihood turn: recalled with explicit historical misconception tag.
  const bayesTurn = memorySectionWithIds({
    statements: [pref, likelihoodMisconception],
    anchor: {
      observations: [
        makeObs({
          id: "m-bayes-1",
          type: "stuck-point",
          bookId: BOOK_ACTINF,
          summary: "区分似然、先验与后验概率",
        }),
      ],
      bookId: BOOK_ACTINF,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(bayesTurn.text).toContain(likelihoodMisconception.id);
  expect(bayesTurn.text).toContain("historical misconception");
  expect(formatStatementLine(likelihoodMisconception)).toContain("historical misconception");
});

// --- Case 6: m-7c69ac73 & s-76d71421 PCA roles (Σ vs U vs u) & contradicted known excluded ---

test("Case 6 (m-7c69ac73 / s-76d71421): contradicted known is excluded, evidence is rescued, and Σ/U/u roles stay distinct", () => {
  const pcaContra = makeObs({
    id: "m-5797487263bf493e",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "不清楚为何新基恰好选协方差矩阵的特征向量",
    body: "仍未理解为何主方向一定是 Σ 的特征向量。",
    created: "2026-12-16",
    updated: "2026-12-16",
  });
  const pcaRoleConfuse = makeObs({
    id: "m-7c69ac7356b74b41",
    type: "stuck-point",
    bookId: BOOK_GENAI,
    summary: "复述 PCA 时把协方差矩阵 Σ 与特征向量矩阵 U 混淆",
    body: `关联 ${pcaContra.id}：对象角色未分清。`,
    conceptAnchors: [
      { kind: "math", symbol: "Σ", object: "covariance matrix", role: "encodes feature variances and covariances", source: "p.36" },
      { kind: "math", symbol: "U", object: "matrix of eigenvectors", role: "projects centered data via XU = Z", source: "p.36" },
      { kind: "math", symbol: "u", object: "single unit eigenvector", role: "one candidate projection direction", source: "p.36" },
    ],
    created: "2026-12-16",
    updated: "2026-12-16",
  });
  const contradictedPcaKnown = makeStmt({
    id: "s-76d71421a014418a",
    kind: "known",
    author: "reader",
    text: "已经掌握 PCA 和协方差矩阵的整体计算路线",
    evidence: ["t-1@thread-pca:1700000000000"],
    contradictedBy: [pcaContra.id],
    lastSupported: "2026-12-11",
  });
  const profileCitingContra = makeStmt({
    id: "s-612d91b55775461f",
    kind: "profile",
    author: "dream",
    text: "喜欢追问设计动机",
    evidence: [pcaContra.id, pcaRoleConfuse.id],
    lastSupported: "2026-12-16",
  });

  const snapshot = lectureObservationSnapshot([
    { observation: pcaContra, thisBook: true },
    { observation: pcaRoleConfuse, thisBook: true },
  ]);
  const res = memorySectionWithIds({
    statements: [contradictedPcaKnown, profileCitingContra],
    anchor: {
      observations: [pcaContra, pcaRoleConfuse],
      bookId: BOOK_GENAI,
      observationSnapshot: snapshot,
    },
    hasObservationTools: true,
  });

  expect(res.text).not.toContain(contradictedPcaKnown.id);
  expect(res.text).toContain(pcaContra.id);
  expect(res.text).toContain(pcaRoleConfuse.id);
  expect(res.text).toContain("Σ — covariance matrix");
  expect(res.text).toContain("U — matrix of eigenvectors");
  expect(res.text).toContain("u — single unit eigenvector");
});

// --- Case 7: m-369d2b7c GQA cross-book relapse reopens closed relation ---

test("Case 7 (m-369d2b7c): cross-book GQA relapse reopens prior closed stuck point and surfaces via query", () => {
  const gqaStuckA = makeObs({
    id: "m-a11a000000000001",
    type: "stuck-point",
    bookId: BOOK_LLM_A,
    summary: "不理解 GQA 如何共享 K/V 头",
    body: "初次阅读 GQA 时混淆分组数量。",
    created: "2026-09-10",
    updated: "2026-09-10",
  });
  const gqaClosed = makeObs({
    id: "m-e0239085558545a4",
    type: "understood-concept",
    bookId: BOOK_LLM_A,
    mastery: "verified-transfer",
    summary: "在书中算例上准确复述并迁移了 GQA 分组共享",
    body: `读者在新配置上正确算出了 KV 缓存节省量，resolved ${gqaStuckA.id}。`,
    created: "2026-09-11",
    updated: "2026-09-11",
  });
  const gqaRelapseB = makeObs({
    id: "m-369d2b7cabfa4b07",
    type: "stuck-point",
    bookId: BOOK_LLM_B,
    summary: "在另一份材料再次遇到 GQA 时又模糊了",
    body: `18 天后换书再遇到 GQA 仍想不起分组关系（此前曾在 ${gqaClosed.id} 复述过）。`,
    created: "2026-09-29",
    updated: "2026-09-29",
  });

  // Before relapse, Book A stuck point was closed.
  expect(openStuckPoints([gqaStuckA, gqaClosed], BOOK_LLM_A)).toEqual([]);
  // After cross-book relapse referencing m-e0239085, BOTH Book B relapse is open AND Book A stuck point reopens!
  expect(openStuckPoints([gqaStuckA, gqaClosed, gqaRelapseB], BOOK_LLM_B).map((o) => o.id)).toEqual([
    gqaRelapseB.id,
  ]);
  expect(openStuckPoints([gqaStuckA, gqaClosed, gqaRelapseB], BOOK_LLM_A).map((o) => o.id)).toEqual([
    gqaStuckA.id,
  ]);

  // Reading selection with queryText mentioning GQA brings back cross-book GQA history.
  const picked = selectLectureObservations({
    observations: [gqaStuckA, gqaClosed, gqaRelapseB],
    bookId: BOOK_LLM_B,
    annotationPages: new Map(),
    focus: null,
    queryText: "GQA 的 KV 头为什么这样分组",
  });
  expect(picked.some((p) => p.observation.id === gqaClosed.id)).toBe(true);
});

// --- Case 8: m-2660db3c & m-609b1f05 Retell cannot-explain rescued from profile blackout ---

test("Case 8 (m-2660db3c / m-609b1f05): Retell cannot-explain observations survive profile coverage", () => {
  const ce1 = makeObs({
    id: "m-2660db3c411af4de",
    type: "cannot-explain",
    summary: "知道 softmax 的两处使用，但理由需要提示",
    body: "复述中无法独立说出注意力与输出层使用 softmax 的动机。",
    updated: "2026-10-05",
  });
  const ce2 = makeObs({
    id: "m-609b1f0512a13db5",
    type: "cannot-explain",
    summary: "能说出多头拆分与拼接，无法解释为何不直接用多个完整宽度的头",
    body: "缺少计算量与参数量对比。",
    updated: "2026-10-06",
  });
  const unrelatedPos = makeObs({
    id: "m-9999999900000001",
    type: "reading-position",
    summary: "ZGCM 读到第 3 节",
    updated: "2026-10-10",
  });
  const coveringProfile = makeStmt({
    id: "s-prof-retell",
    kind: "profile",
    author: "dream",
    text: "复述时能记住流程但常漏掉设计动机",
    evidence: [ce1.id, ce2.id],
    lastSupported: "2026-10-10",
  });

  const retellSnap = buildObservationSnapshot([ce1, ce2, unrelatedPos]);
  // Direct dropCoveredObservations check too (even if passed explicitly in covered).
  const direct = dropCoveredObservations(retellSnap, new Set([ce1.id, ce2.id]));
  expect(direct).toContain(ce1.id);
  expect(direct).toContain(ce2.id);

  // Full Retell memorySectionWithIds check (bookId = "").
  const res = memorySectionWithIds({
    statements: [coveringProfile],
    anchor: {
      observations: [ce1, ce2, unrelatedPos],
      bookId: "",
      observationSnapshot: retellSnap,
    },
    hasObservationTools: true,
  });
  expect(res.text).toContain(ce1.id);
  expect(res.text).toContain(ce2.id);
  expect(res.shown).toContain(ce1.id);
  expect(res.shown).toContain(ce2.id);
});

// --- Case 9: m-2a247c87 rotation example prioritized via currentAnnotationId & page ---

test("Case 9 (m-2a247c87): current-annotation rotation-example correction ranks first over newer unrelated notes", () => {
  const pages = annotationPageMap([
    mark("ann-rot", 28),
    mark("ann-p29", 29),
    mark("ann-other", 180),
  ]);
  const rotationCorrection = makeObs({
    id: "m-2a247c87e1734770",
    type: "correction",
    bookId: BOOK_GENAI,
    anchors: { annotationIds: ["ann-rot"], messageIds: [] },
    summary: "读者希望继续使用书上的旋转例子，换成全连接层偏离了问题",
    body: "不要换成全连接层类比，沿用书上 2D 旋转例子继续算。",
    created: "2026-09-12",
    updated: "2026-09-12",
  });
  const noise: Observation[] = Array.from({ length: 20 }, (_, i) =>
    makeObs({
      id: `m-noise${String(i).padStart(10, "0")}`,
      type: "stuck-point",
      bookId: BOOK_GENAI,
      anchors: { annotationIds: ["ann-other"], messageIds: [] },
      summary: `第 180 页无关卡点 ${i}`,
      updated: `2026-12-${String(16 - (i % 10)).padStart(2, "0")}`,
    }),
  );

  const picked = selectLectureObservations({
    observations: [...noise, rotationCorrection],
    bookId: BOOK_GENAI,
    annotationPages: pages,
    focus: null,
    currentAnnotationId: "ann-rot",
    currentPage: 28,
    queryText: "还是按书上这个旋转矩阵继续算",
  });
  expect(picked[0].observation.id).toBe(rotationCorrection.id);
  expect(picked[0].thisBook).toBe(true);

  const snapshot = lectureObservationSnapshot(picked);
  const res = memorySectionWithIds({
    statements: [
      makeStmt({
        id: "s-prof-rot",
        kind: "profile",
        evidence: [rotationCorrection.id],
        text: "希望沿着当前例子拆解",
      }),
    ],
    anchor: {
      observations: [...noise, rotationCorrection],
      bookId: BOOK_GENAI,
      observationSnapshot: snapshot,
    },
    hasObservationTools: true,
  });
  expect(res.text).toContain(rotationCorrection.id);
  expect(res.text).toContain("沿用书上 2D 旋转例子");
});

// --- Case 10: m-06fe32d5 camera imaging analogy preserves generative direction + unverified boundary ---

test("Case 10 (m-06fe32d5): camera imaging analogy reuses generative direction with explicit boundary and unverified gap", () => {
  const genStuck = makeObs({
    id: "m-b22b000000000001",
    type: "stuck-point",
    bookId: BOOK_ACTINF,
    summary: "图像识别类比只解释了推断方向，尚未分清生成方向与概率模型区别",
    body: "容易把生成模型误当成从已有图像选特征。",
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  const cameraAnalogy = makeObs({
    id: "m-06fe32d5992f48ff",
    type: "understood-concept",
    bookId: BOOK_ACTINF,
    mastery: "reader-recalled-one-relation",
    summary: "用相机成像方向接通了世界状态产生观测的生成方向",
    unverified: "真实生成过程与描述该过程的概率模型之间的区别尚未由读者复述确认",
    analogy: "真实场景经曝光、感光芯片与 ISP 形成像素观测",
    analogyBoundary: "仅说明从隐状态到观测的生成方向，不能混同物理成像过程与概率生成模型本身",
    body: `Partial progress on ${genStuck.id}: 读者抓住了由世界产生观测的方向。`,
    created: "2026-12-11",
    updated: "2026-12-11",
  });

  // Must NOT falsely close genStuck (mastery is provisional reader-recalled-one-relation).
  expect(openStuckPoints([genStuck, cameraAnalogy], BOOK_ACTINF).map((o) => o.id)).toEqual([
    genStuck.id,
  ]);

  const res = memorySectionWithIds({
    statements: [],
    anchor: {
      observations: [genStuck, cameraAnalogy],
      bookId: BOOK_ACTINF,
      observationSnapshot: "",
    },
    hasObservationTools: true,
  });
  expect(res.text).toContain(genStuck.id);
  expect(res.text).toContain("unverified: 真实生成过程与描述该过程的概率模型之间的区别尚未由读者复述确认");
  expect(res.text).toContain(
    "真实场景经曝光、感光芯片与 ISP 形成像素观测 | Boundary: 仅说明从隐状态到观测的生成方向，不能混同物理成像过程与概率生成模型本身",
  );
});

// --- Budget & Scale: 132-statement ~8.8k dump capped under <=1,500 reading / <=300 non-reading ---

test("Budget regression: 132 statements + 43 open stuck points + 14 bodies stay <= 1,500 reading and <= 300 non-reading", () => {
  // Construct a realistic 136-statement store mirroring Astra Max's real AppData:
  // 77 profile (mix of stable preferences + ephemeral local progress),
  // 55 known (including contradicted + unrelated + 1 relevant), 4 stale concerns.
  const statements: Statement[] = [];
  for (let i = 0; i < 15; i++) {
    statements.push(
      makeStmt({
        id: `s-prof-stable-${String(i).padStart(3, "0")}`,
        kind: "profile",
        author: i < 8 ? "reader" : "dream",
        text: `教学偏好 ${i}：希望先用人话解释核心含义，再按需要补充具体数值推导，不要上来直接堆公式。`,
        lastSupported: `2026-12-${String(16 - (i % 10)).padStart(2, "0")}`,
      }),
    );
  }
  for (let i = 0; i < 62; i++) {
    statements.push(
      makeStmt({
        id: `s-prof-ephem-${String(i).padStart(3, "0")}`,
        kind: "profile",
        author: i % 2 === 0 ? "reader" : "dream",
        text: `对第 ${i + 1} 块内容感觉大致理解，要求继续，这部分我们就算学完了（收口记录 ${i}）。`,
        lastSupported: `2026-09-${String((i % 28) + 1).padStart(2, "0")}`,
      }),
    );
  }
  for (let i = 0; i < 53; i++) {
    statements.push(
      makeStmt({
        id: `s-known-unrel-${String(i).padStart(3, "0")}`,
        kind: "known",
        author: "reader",
        text: `历史知识点 ${i}：关于强化学习策略梯度、门控循环单元、量化投资回测和期权定价模型的局部笔记说明。`,
        lastSupported: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
      }),
    );
  }
  // 1 contradicted known + 1 relevant uncontradicted known
  statements.push(
    makeStmt({
      id: "s-known-contra-001",
      kind: "known",
      author: "reader",
      text: "已彻底掌握 PCA 协方差矩阵与特征向量的全部推导",
      contradictedBy: ["m-pca-contra000001"],
      lastSupported: "2026-12-11",
    }),
  );
  statements.push(
    makeStmt({
      id: "s-known-relev-001",
      kind: "known",
      author: "reader",
      text: "熟悉矩阵转置与中心化数据均值归零的基本代数运算",
      lastSupported: "2026-12-14",
    }),
  );
  // 4 stale concerns (last supported in Sept/Oct relative to Dec 16)
  for (let i = 0; i < 4; i++) {
    statements.push(
      makeStmt({
        id: `s-concern-stale-${i}`,
        kind: "concern",
        author: "reader",
        text: `三天备餐安排与旧追踪主题 ${i}`,
        lastSupported: i === 0 ? "2026-09-14" : "2026-10-26",
      }),
    );
  }

  // Raw unconditional dump of the 132 active profile+known statements alone is ~7,000+ tokens!
  const rawDumpTokens = estimateTextTokens(
    statements
      .filter((s) => s.kind === "profile" || s.kind === "known")
      .map(formatStatementLine)
      .join("\n"),
  );
  expect(rawDumpTokens).toBeGreaterThan(5000);

  // 43 open stuck points + 14 selected snapshot entries with bodies
  const openObs: Observation[] = Array.from({ length: 43 }, (_, i) =>
    makeObs({
      id: `m-0000${String(i).padStart(12, "0")}`,
      type: "stuck-point",
      bookId: BOOK_GENAI,
      anchors: { annotationIds: [i === 0 ? "ann-cur" : `ann-${i}`], messageIds: [] },
      summary:
        i === 0
          ? "中心化后投影均值为什么为零与协方差矩阵 Σ 的关系"
          : `第 ${i + 10} 页历史卡点：关于矩阵特征值分解与坐标变换步骤 ${i} 的具体推导疑惑`,
      body: `详细上下文与历史交互记录 ${i}：`.repeat(8),
      created: "2026-12-01",
      updated: `2026-12-${String(16 - (i % 15)).padStart(2, "0")}`,
    }),
  );
  const picks = selectLectureObservations({
    observations: openObs,
    bookId: BOOK_GENAI,
    annotationPages: annotationPageMap([mark("ann-cur", 36)]),
    focus: null,
    currentAnnotationId: "ann-cur",
    currentPage: 36,
    queryText: "中心化后投影均值为什么为零",
  });
  const snapshot = lectureObservationSnapshot(picks);

  // 1. Reading turn: strictly <= 1,500 tokens, current mark preserved, contradicted excluded, 0 duplicate IDs.
  const reading = memorySectionWithIds({
    statements,
    anchor: {
      observations: openObs,
      bookId: BOOK_GENAI,
      observationSnapshot: snapshot,
    },
    hasObservationTools: true,
    asOfDay: "2026-12-16",
  });
  const readingTokens = estimateTextTokens(reading.text);
  expect(readingTokens).toBeLessThanOrEqual(READING_MEMORY_TOKEN_BUDGET);
  expect(reading.text).toContain("m-0000000000000000"); // current-annotation hit preserved
  expect(reading.text).toContain("s-known-relev-001"); // relevant known included
  expect(reading.text).not.toContain("s-known-contra-001"); // contradicted known excluded
  expect(reading.text).not.toContain("s-concern-stale-0"); // stale concern excluded
  expect(reading.text).not.toContain("s-prof-ephem-000"); // ephemeral progress demoted below stable prefs
  expect(new Set(reading.shown).size).toBe(reading.shown.length); // 0 duplicate IDs

  // 2. Non-reading / door turn (unfiled, hasObservationTools: false): strictly <= 300 tokens.
  const doorUnfiled = memorySectionWithIds({
    statements,
    hasObservationTools: false,
    asOfDay: "2026-12-16",
  });
  expect(estimateTextTokens(doorUnfiled.text)).toBeLessThanOrEqual(NON_READING_MEMORY_TOKEN_BUDGET);
  expect(doorUnfiled.shown.length).toBeGreaterThan(0);
  expect(doorUnfiled.text).not.toContain("s-known-unrel-000");
  expect(doorUnfiled.text).not.toContain("s-known-contra-001");

  // 3. Non-reading / door turn (filed, hasObservationTools: true): strictly <= 300 tokens.
  const doorFiled = memorySectionWithIds({
    statements,
    hasObservationTools: true,
    asOfDay: "2026-12-16",
  });
  expect(estimateTextTokens(doorFiled.text)).toBeLessThanOrEqual(NON_READING_MEMORY_TOKEN_BUDGET);
  expect(doorFiled.text).toContain("observation_search");

  // 4. Standalone readerStatementSection: strictly <= 300 tokens, stale concerns & contradicted excluded.
  const standalone = readerStatementSection(statements, { asOfDay: "2026-12-16" });
  expect(estimateTextTokens(standalone)).toBeLessThanOrEqual(NON_READING_MEMORY_TOKEN_BUDGET);
  expect(standalone).not.toContain("s-concern-stale-0");
  expect(standalone).not.toContain("s-known-contra-001");
});

// --- Concurrency: 2 (and 8) parallel createStatement() calls never lose an update ---

test("Concurrency regression: parallel createStatement() calls on the same path persist every record", async () => {
  const files = new Map<string, string>();
  let minted = 0;
  const store = createStatementStore(
    {
      async read(path) {
        await Promise.resolve();
        return files.get(path) ?? null;
      },
      async write(path, content) {
        await Promise.resolve();
        files.set(path, content);
      },
      async observationDates() {
        return { first: "2026-12-16", last: "2026-12-16" };
      },
      newId: () => `s-${String(++minted).padStart(16, "0")}`,
    },
    "statements-phase1-race.json",
  );

  const created = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      store.createStatement({
        kind: i % 2 === 0 ? "profile" : "known",
        text: `Concurrent statement ${i}`,
        author: "reader",
        evidence: ["m-1111111111111111"],
      }),
    ),
  );
  const persisted = await store.listStatements();
  expect(persisted).toHaveLength(8);
  expect(persisted.map((s) => s.id)).toEqual(created.map((s) => s.id));
});
