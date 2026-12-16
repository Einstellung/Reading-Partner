// Minimal semantic and mastery guardrails before persisting observations or
// statements. Pure — shared by observation_update, statement_write, and dream
// proposal validation so the same standards hold across live reading,
// distillation, and nightly consolidation.

import { oneLine } from "../../platform/std/text";
import {
  isPaperAnchorField,
  PAPER_ANCHOR_FIELDS,
  type ConceptAnchor,
  type MasteryEvidenceLevel,
  type ObservationType,
} from "./types";

export type GuardrailIssueCode =
  | "weak-mastery-evidence"
  | "missing-unverified"
  | "missing-analogy-boundary"
  | "overbroad-generalization"
  | "quantity-conflation"
  | "invalid-concept-anchor";

export interface GuardrailIssue {
  code: GuardrailIssueCode;
  message: string;
}

// --- concept anchor normalization & validation ---

export function normalizeConceptAnchors(
  raw: unknown,
): { anchors: ConceptAnchor[]; error?: string } {
  if (raw === undefined) return { anchors: [] };
  if (!Array.isArray(raw)) {
    return { anchors: [], error: "conceptAnchors must be an array of math or paper anchors." };
  }
  const anchors: ConceptAnchor[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { anchors: [], error: `conceptAnchors[${i}] must be an object.` };
    }
    const obj = item as Record<string, unknown>;
    const source =
      typeof obj.source === "string" && obj.source.trim() !== "" ? oneLine(obj.source) : undefined;
    if (obj.kind === "math") {
      const symbol = typeof obj.symbol === "string" ? oneLine(obj.symbol) : "";
      const object = typeof obj.object === "string" ? oneLine(obj.object) : "";
      const role = typeof obj.role === "string" ? oneLine(obj.role) : "";
      if (!symbol || !object || !role) {
        return {
          anchors: [],
          error: `conceptAnchors[${i}] (math) requires non-empty symbol, object, and role.`,
        };
      }
      anchors.push({ kind: "math", symbol, object, role, ...(source ? { source } : {}) });
      continue;
    }
    if (obj.kind === "paper") {
      const aspect = typeof obj.aspect === "string" ? obj.aspect.trim() : "";
      const label = typeof obj.label === "string" ? oneLine(obj.label) : "";
      const detail = typeof obj.detail === "string" ? oneLine(obj.detail) : "";
      if (!isPaperAnchorField(aspect)) {
        return {
          anchors: [],
          error: `conceptAnchors[${i}] (paper) aspect must be one of: ${PAPER_ANCHOR_FIELDS.join(" | ")}.`,
        };
      }
      if (!label || !detail) {
        return {
          anchors: [],
          error: `conceptAnchors[${i}] (paper) requires non-empty label and detail.`,
        };
      }
      anchors.push({ kind: "paper", aspect, label, detail, ...(source ? { source } : {}) });
      continue;
    }
    return {
      anchors: [],
      error: `conceptAnchors[${i}] kind must be "math" or "paper".`,
    };
  }
  return { anchors };
}

// --- semantic text guardrails ---

// Qualifiers that state an explicit boundary or exception (so a note discussing
// the exact condition or contrasting an error is allowed). Note: bare "特例" is
// intentionally excluded because "一维刚好约掉只是特例，高维抵消不了" calls 1D
// a special case while still asserting an unbounded falsehood about higher dims.
const BOUNDARY_QUALIFIER =
  /当且仅当|除非|一般(来说|情况下|而言)?|通常|未必|不一定|例外|可交换|可约掉|AT\s*=\s*TA|TA\s*=\s*AT|T\s*=\s*\d*\s*I|标量(倍|阵|矩阵)|单位(阵|矩阵)|子空间|仅当|\biff\b|\bunless\b|\bexcept\b|\bcommut(e|es|ing|ative)\b|\bin general\b|\busually\b|\bgenerally\b|\bscalar\b|\bsubspace\b|\bonly when\b/i;

// Framing that explicitly contrasts, negates, or records a misconception rather
// than asserting the false conflation as fact.
const CONTRAST_OR_MISCONCEPTION =
  /不是|不等于|而非|区别于|区分|不同于|误以为|误解|误把|误将|混淆|错把|错将|并非|而不是|\bnot\b|\bdistinct from\b|\bunlike\b|\brather than\b|\bvs\.?\b|\bversus\b|\bmistook\b|\bconfused\b|\bwrongly\b|\bmisconception\b/i;

// Over-broad universal generalizations observed in real chat logs (e.g. turning
// a 1D dual-ruler analogy into "higher dimensions never cancel" or claiming
// dimensionality reduction can never reconstruct exactly).
const OVERBROAD_PATTERNS: readonly RegExp[] = [
  /(高维|二维|多维|矩阵)[^\n。；;]{0,16}(抵消不了|无法抵消|不能抵消|约不掉|无法约掉|不能约掉|永远不能约掉|永远抵消不了|一定不能抵消)/,
  /(高维|二维|多维|矩阵)[^\n。；;]{0,16}(永远|绝对|必然)[^\n。；;]{0,10}(会变|改变|不同|无法约|不能约|抵消不了)/,
  /(丢|降|减少)[^\n。；;]{0,6}维[^\n。；;]{0,12}(永远|绝对|必然|一定)[^\n。；;]{0,8}(无法|不能|不可能)[^\n。；;]{0,8}重构/,
  /\b(higher dimensions?|2d|n-d|matrices|matrix)\b[^\n.;]{0,24}\b(never cancel|cannot cancel|can never cancel|always change|never commute)\b/i,
  /\b(dropping|losing|reducing)\s+dimensions?\b[^\n.;]{0,20}\b(never|cannot ever|impossible to)\s+(exact(ly)?\s+)?reconstruct/i,
];

// Local/projected vs global/total quantity conflations (e.g. labelling single-
// direction projected variance as total variance).
const QUANTITY_CONFLATION_PATTERNS: readonly RegExp[] = [
  /(总方差|整体方差)[^\n。；;]{0,18}(随|在)[^\n。；;]{0,24}(方向|角度|主方向|特征值)[^\n。；;]{0,18}(变化|改变|加权平均|投影)/,
  /投影方差\s*(就是|等于|即|即为|=)\s*(总方差|整体方差)/,
  /(总方差|整体方差)\s*(就是|等于|即|即为|=)\s*投影方差/,
  /\btotal variance\b[^\n.;]{0,24}\b(varies with|changes with|weighted average between|along (a|one|the) direction|projected)\b/i,
  /\bprojected variance\s*(is|equals|=)\s*total variance\b/i,
  /\btotal variance\s*(is|equals|=)\s*projected variance\b/i,
];

// Explicit weak mastery justifications inside prose (e.g., closing a concept as
// mastered only because the reader said "懂了" or parroted a formula form).
const WEAK_MASTERY_PROSE_PATTERNS: readonly RegExp[] = [
  /(仅|只|单纯)?(因为|凭|依据)?(读者|用户)(说|表示)(了)?[「"“]?((我)?(听)?懂了|明白了|学会了|got it|understood)[」"”]?[^\n。；;]{0,12}(已掌握|已理解|关闭|settled|mastered)/i,
  /(仅|只|单纯)?(复述|照念|重复)(了)?公式(形式)?[^\n。；;]{0,12}(已掌握|已理解|关闭|settled|mastered)/i,
  /\b(only|just|merely)\s+(said|replied)\s+["']?(got it|understood|i see|makes sense|懂了)["']?/i,
  /\b(only|just|merely)\s+(parroted|repeated)\s+(the\s+)?formula\b/i,
  /\b(explained to (the )?reader|ai explained)\b[^\n.;]{0,24}\b(so|therefore|thus)\s+(mastered|understood|closed)\b/i,
];

// Run minimal semantic guardrails on prose being persisted. `contextText` can
// carry companion text (such as an explicit `analogyBoundary` or `boundary`
// field) so a boundary stated in the companion field satisfies the check.
export function checkTextSemanticGuardrails(
  text: string,
  contextText = "",
): GuardrailIssue[] {
  const issues: GuardrailIssue[] = [];
  const trimmed = text.trim();
  if (!trimmed) return issues;
  const combined = contextText ? `${trimmed}\n${contextText}` : trimmed;

  const hasOverbroad = OVERBROAD_PATTERNS.some((re) => re.test(trimmed));
  if (hasOverbroad && !BOUNDARY_QUALIFIER.test(combined) && !CONTRAST_OR_MISCONCEPTION.test(combined)) {
    issues.push({
      code: "overbroad-generalization",
      message:
        "Semantic guardrail: avoid storing over-broad universal claims without their validity " +
        'boundary (e.g., state "in higher dims A⁻¹TA = T iff AT = TA, so T = 3I still commutes" ' +
        'rather than "higher dimensions never cancel"). Add the condition/boundary explicitly.',
    });
  }

  const hasConflation = QUANTITY_CONFLATION_PATTERNS.some((re) => re.test(trimmed));
  if (hasConflation && !CONTRAST_OR_MISCONCEPTION.test(combined)) {
    issues.push({
      code: "quantity-conflation",
      message:
        "Semantic guardrail: keep local/projected quantities distinct from global/total invariants " +
        "(e.g., single-direction projected variance varies with angle, while total variance Tr(Σ) " +
        "stays invariant). Verify which quantity the claim names before saving.",
    });
  }

  return issues;
}

export function isWeakMasteryLevel(mastery?: MasteryEvidenceLevel): boolean {
  return mastery === "explained-to-reader" || mastery === "reader-said-understood";
}

export interface ObservationGuardrailInput {
  type: ObservationType;
  summary: string;
  body: string;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  analogy?: string;
  analogyBoundary?: string;
}

export function validateObservationWrite(input: ObservationGuardrailInput): GuardrailIssue[] {
  const issues: GuardrailIssue[] = [];
  const analogy = input.analogy?.trim() ?? "";
  const analogyBoundary = input.analogyBoundary?.trim() ?? "";
  const unverified = input.unverified?.trim() ?? "";

  if (analogy && !analogyBoundary) {
    issues.push({
      code: "missing-analogy-boundary",
      message:
        "Recording an effective analogy requires `analogyBoundary`: state explicitly where the " +
        "analogy stops applying (e.g. 1D dual-ruler shows input/output conversion; in higher dims " +
        "A⁻¹TA = T iff AT = TA) so future turns do not over-generalize it.",
    });
  }

  if (input.type === "understood-concept" && isWeakMasteryLevel(input.mastery)) {
    issues.push({
      code: "weak-mastery-evidence",
      message:
        `Cannot record an understood-concept observation with mastery "${input.mastery}". ` +
        'AI explaining a concept or the reader merely saying "懂了"/"got it" or parroting a formula ' +
        "is not mastery evidence: keep the stuck-point open, or wait until the reader recalls a " +
        'relation in their own words ("reader-recalled-one-relation" + `unverified`) or applies it ' +
        'on a new case ("verified-transfer").',
    });
  }

  if (input.mastery === "reader-recalled-one-relation" && !unverified) {
    issues.push({
      code: "missing-unverified",
      message:
        'Mastery level "reader-recalled-one-relation" is provisional/partial progress and requires ' +
        "`unverified`: record what has not yet been tested (e.g., applying the idea on a new 2D example).",
    });
  }

  const prose = `${input.summary}\n${input.body}`;
  if (
    input.type === "understood-concept" &&
    WEAK_MASTERY_PROSE_PATTERNS.some((re) => re.test(prose))
  ) {
    issues.push({
      code: "weak-mastery-evidence",
      message:
        "Cannot mark a concept as understood based solely on AI explanation, the reader saying " +
        '"懂了"/"got it", or parroting a formula form. Keep the stuck point open and record what ' +
        "remains unverified.",
    });
  }

  const boundaryContext = [analogyBoundary, input.body].filter(Boolean).join("\n");
  // Check summary + body + analogy together against semantic guardrails.
  const semanticIssues = checkTextSemanticGuardrails(
    [input.summary, input.body, analogy].filter(Boolean).join("\n"),
    boundaryContext,
  );
  issues.push(...semanticIssues);

  return issues;
}

export interface StatementGuardrailInput {
  kind: string;
  text: string;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  boundary?: string;
}

export function validateStatementWrite(input: StatementGuardrailInput): GuardrailIssue[] {
  const issues: GuardrailIssue[] = [];
  const text = input.text.trim();
  const unverified = input.unverified?.trim() ?? "";
  const boundary = input.boundary?.trim() ?? "";

  if (input.kind === "known" && isWeakMasteryLevel(input.mastery)) {
    issues.push({
      code: "weak-mastery-evidence",
      message:
        `Cannot write a settled mastery statement with mastery "${input.mastery}". ` +
        'Saying "懂了"/"got it" or parroting a formula is not mastery; omit settled mastery or ' +
        'mark partial progress as "reader-recalled-one-relation" with `unverified`.',
    });
  }

  if (input.mastery === "reader-recalled-one-relation" && !unverified) {
    issues.push({
      code: "missing-unverified",
      message:
        'Mastery level "reader-recalled-one-relation" requires `unverified`: state what remains ' +
        "untested before saving.",
    });
  }

  if (input.kind === "known" && WEAK_MASTERY_PROSE_PATTERNS.some((re) => re.test(text))) {
    issues.push({
      code: "weak-mastery-evidence",
      message:
        "Cannot write a known mastery statement justified solely by AI explanation, the reader " +
        'saying "懂了"/"got it", or formula parroting.',
    });
  }

  issues.push(...checkTextSemanticGuardrails(text, boundary));
  return issues;
}
