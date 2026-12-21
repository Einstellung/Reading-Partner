// Minimal semantic and mastery guardrails before persisting observations or
// statements. Pure — shared by observation_update, statement_write, and dream
// proposal validation so the same standards hold across live reading,
// distillation, and nightly consolidation.
//
// Two severities:
// - "error": hard structural contract violations (omitted/weak mastery on
//   understood-concept, unverified verified-transfer without reader evidence,
//   in-place stuck-point downgrade, missing `unverified` on partial recall,
//   missing `analogyBoundary` on analogy, malformed conceptAnchors).
// - "warning": soft semantic prose flags (over-broad boundary-less claims,
//   projected-vs-total variance conflations) surfaced back to the model without
//   hard-blocking legitimate mathematical prose.

import { oneLine } from "../../platform/std/text";
import { recordsGraspedProgress } from "./open-stuck";
import {
  isPaperAnchorField,
  PAPER_ANCHOR_FIELDS,
  type ConceptAnchor,
  type MasteryEvidenceLevel,
  type ObservationType,
} from "./types";

export type GuardrailIssueCode =
  | "missing-mastery"
  | "weak-mastery-evidence"
  | "missing-reader-evidence"
  | "invalid-stuck-transition"
  | "missing-unverified"
  | "missing-analogy-boundary"
  | "overbroad-generalization"
  | "quantity-conflation"
  | "invalid-concept-anchor"
  | "question-shaped-known"
  | "unverified-paraphrase"
  | "stuck-point-records-progress"
  | "invalid-resolves";

export type GuardrailSeverity = "error" | "warning";

export interface GuardrailIssue {
  code: GuardrailIssueCode;
  severity: GuardrailSeverity;
  message: string;
}

export function blockingGuardrailIssues(issues: readonly GuardrailIssue[]): GuardrailIssue[] {
  return issues.filter((i) => i.severity === "error");
}

export function warningGuardrailIssues(issues: readonly GuardrailIssue[]): GuardrailIssue[] {
  return issues.filter((i) => i.severity === "warning");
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

// --- soft semantic prose checks ---

// Explicit boundary/exception qualifiers. Negative lookbehinds prevent negated
// forms ("不可交换", "不能约掉", "non-commutative") from acting as qualifiers;
// bare "特例" is excluded because "一维刚好约掉只是特例，高维抵消不了" still
// states an unbounded falsehood about higher dimensions.
const BOUNDARY_QUALIFIER =
  /当且仅当|除非|一般(来说|情况下|而言)?|通常|未必|不一定|例外|(?<![不非无未难])可交换|(?<![不非无未难])可约掉|AT\s*=\s*TA|TA\s*=\s*AT|T\s*=\s*\d*\s*I|标量(倍|阵|矩阵)|单位(阵|矩阵)|子空间|仅当|\biff\b|\bunless\b|\bexcept\b|(?<!non-?)\bcommut(e|es|ing|ative)\b|\bin general\b|\busually\b|\bgenerally\b|\bscalar\b|\bsubspace\b|\bonly when\b/i;

// Framing that explicitly contrasts, negates, or records a misconception within
// the same sentence rather than asserting the false conflation as fact.
const CONTRAST_OR_MISCONCEPTION =
  /不是|不等于|而非|区别于|区分|不同于|误以为|误解|误把|误将|混淆|错把|错将|并非|而不是|\bnot\b|\bdistinct from\b|\bunlike\b|\brather than\b|\bvs\.?\b|\bversus\b|\bmistook\b|\bconfused\b|\bwrongly\b|\bmisconception\b/i;

const OVERBROAD_PATTERNS: readonly RegExp[] = [
  /(高维|二维|多维|矩阵|相似变换)[^\n。；;]{0,18}(抵消不了|无法抵消|不能抵消|约不掉|无法约掉|不能约掉|永远不能约掉|永远抵消不了|一定不能抵消)/,
  /(高维|二维|多维|矩阵|相似变换)[^\n。；;]{0,18}(永远|绝对|必然|不可能)[^\n。；;]{0,14}(会变|改变|不同|无法约|不能约|抵消不了|保持原矩阵不变|保持不变)/,
  /(丢|降|减少)[^\n。；;]{0,6}维[^\n。；;]{0,12}(永远|绝对|必然|一定)[^\n。；;]{0,8}(无法|不能|不可能)[^\n。；;]{0,8}重构/,
  /\b(higher dimensions?|2d|n-d|matrices|matrix)\b[^\n.;]{0,24}\b(never cancel|cannot cancel|can never cancel|always change|never commute)\b/i,
  /\b(dropping|losing|reducing)\s+dimensions?\b[^\n.;]{0,20}\b(never|cannot ever|impossible to)\s+(exact(ly)?\s+)?reconstruct/i,
];

// Local/projected vs global/total quantity conflations. Carefully excludes true
// trace/sum identities such as "总方差在任一正交归一基下等于各方向的投影方差之和".
const QUANTITY_CONFLATION_PATTERNS: readonly RegExp[] = [
  /(总方差|整体方差)[^\n。；;]{0,18}(随|在)[^\n。；;]{0,24}(方向|角度|主方向|特征值)[^\n。；;]{0,18}(变化|改变|波动|加权平均)/,
  /投影方差\s*(就是|等于|即|即为|=)\s*(总方差|整体方差)/,
  /(总方差|整体方差)\s*(就是|等于|即|即为|=)\s*(单个?方向(的)?)?投影方差(?!之和|的和|总和|累加)/,
  /\btotal variance\b[^\n.;]{0,24}\b(varies with|changes with|weighted average between|along (a|one|the) direction)\b/i,
  /\bprojected variance\s*(is|equals|=)\s*total variance\b/i,
  /\btotal variance\s*(is|equals|=)\s*(a\s+|single[- ]direction\s+)?projected variance\b/i,
];

// Explicit weak mastery justifications inside prose.
const WEAK_MASTERY_PROSE_PATTERNS: readonly RegExp[] = [
  /(仅|只|单纯)?(因为|凭|依据)?(读者|用户)(说|表示)(了)?[「"“]?((我)?(听)?懂了|明白了|学会了|got it|understood)[」"”]?[^\n。；;]{0,12}(已掌握|已理解|关闭|settled|mastered)/i,
  /(仅|只|单纯)?(复述|照念|重复)(了)?公式(形式)?[^\n。；;]{0,12}(已掌握|已理解|关闭|settled|mastered)/i,
  /\b(only|just|merely)\s+(said|replied)\s+["']?(got it|understood|i see|makes sense|懂了)["']?/i,
  /\b(only|just|merely)\s+(parroted|repeated)\s+(the\s+)?formula\b/i,
  /\b(explained to (the )?reader|ai explained)\b[^\n.;]{0,24}\b(so|therefore|thus)\s+(mastered|understood|closed)\b/i,
];

function splitSentences(text: string): string[] {
  return text
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Run soft semantic checks sentence by sentence so an unrelated negation in
// another sentence ("不是在问别的问题。") cannot exempt an erroneous sentence.
// `boundaryContext` carries explicit boundary metadata (e.g. `analogyBoundary`
// or `boundary`) that applies to the whole claim.
export function checkTextSemanticGuardrails(
  text: string,
  boundaryContext = "",
): GuardrailIssue[] {
  const issues: GuardrailIssue[] = [];
  const trimmed = text.trim();
  if (!trimmed) return issues;
  const sentences = splitSentences(trimmed);
  const explicitBoundary = boundaryContext.trim();

  const overbroadSentence = sentences.find((sentence) => {
    if (!OVERBROAD_PATTERNS.some((re) => re.test(sentence))) return false;
    const scope = explicitBoundary ? `${sentence}\n${explicitBoundary}` : sentence;
    return !BOUNDARY_QUALIFIER.test(scope) && !CONTRAST_OR_MISCONCEPTION.test(sentence);
  });
  if (overbroadSentence) {
    issues.push({
      code: "overbroad-generalization",
      severity: "warning",
      message:
        "Semantic check warning: possible over-broad claim without an explicit validity boundary " +
        '(e.g., "A⁻¹TA = T iff AT = TA, so T = 3I still commutes" rather than "higher dimensions never cancel").',
    });
  }

  const conflationSentence = sentences.find((sentence) => {
    if (!QUANTITY_CONFLATION_PATTERNS.some((re) => re.test(sentence))) return false;
    return !CONTRAST_OR_MISCONCEPTION.test(sentence);
  });
  if (conflationSentence) {
    issues.push({
      code: "quantity-conflation",
      severity: "warning",
      message:
        "Semantic check warning: keep local/projected quantities distinct from global/total invariants " +
        "(e.g., single-direction projected variance varies with angle, while total variance Tr(Σ) stays invariant).",
    });
  }

  return issues;
}

export function isWeakMasteryLevel(mastery?: MasteryEvidenceLevel): boolean {
  return mastery === "explained-to-reader" || mastery === "reader-said-understood";
}

export interface ObservationGuardrailInput {
  type: ObservationType;
  previousType?: ObservationType;
  summary: string;
  body: string;
  mastery?: MasteryEvidenceLevel;
  unverified?: string;
  analogy?: string;
  analogyBoundary?: string;
  // Whether this write has verified reader (user) evidence backing a
  // `verified-transfer` claim (e.g., at least one cited user transcript line).
  hasReaderEvidence?: boolean;
  // Stuck-point ids this observation says the reader got past (types.ts).
  resolves?: readonly string[];
}

export function validateObservationWrite(input: ObservationGuardrailInput): GuardrailIssue[] {
  const issues: GuardrailIssue[] = [];
  const analogy = input.analogy?.trim() ?? "";
  const analogyBoundary = input.analogyBoundary?.trim() ?? "";
  const unverified = input.unverified?.trim() ?? "";

  if (analogy && !analogyBoundary) {
    issues.push({
      code: "missing-analogy-boundary",
      severity: "error",
      message:
        "Recording an effective analogy requires `analogyBoundary`: state explicitly where the " +
        "analogy stops applying (e.g. A⁻¹TA = T iff AT = TA) so future turns do not over-generalize it.",
    });
  }

  // Block in-place stuck-point -> understood-concept/can-explain conversion
  // unless backed by verified-transfer with reader evidence.
  if (
    input.previousType === "stuck-point" &&
    input.type !== "stuck-point" &&
    (input.type === "understood-concept" || input.type === "can-explain") &&
    input.mastery !== "verified-transfer"
  ) {
    issues.push({
      code: "invalid-stuck-transition",
      severity: "error",
      message:
        `Cannot convert a stuck-point into "${input.type}" without mastery "verified-transfer" ` +
        "backed by reader evidence. Keep the stuck-point open and record partial progress in a " +
        'separate observation naming its id (mastery "reader-recalled-one-relation" + `unverified`).',
    });
  } else if (input.type === "understood-concept" && input.mastery === undefined) {
    issues.push({
      code: "missing-mastery",
      severity: "error",
      message:
        'Writing an understood-concept observation requires an explicit `mastery` level: ' +
        '"reader-recalled-one-relation" (with `unverified`) for partial progress, or ' +
        '"verified-transfer" (backed by reader evidence) for settled mastery.',
    });
  }

  if (input.type === "understood-concept" && isWeakMasteryLevel(input.mastery)) {
    issues.push({
      code: "weak-mastery-evidence",
      severity: "error",
      message:
        `Cannot record an understood-concept observation with mastery "${input.mastery}". ` +
        'AI explaining a concept or the reader merely saying "懂了"/"got it" or parroting a formula ' +
        "is not mastery evidence: keep the stuck-point open, or wait for independent recall " +
        '("reader-recalled-one-relation" + `unverified`) or transfer ("verified-transfer").',
    });
  }

  if (input.mastery === "verified-transfer" && input.hasReaderEvidence === false) {
    issues.push({
      code: "missing-reader-evidence",
      severity: "error",
      message:
        'Mastery level "verified-transfer" requires verified reader (user) evidence (at least one ' +
        "cited user message in transcript passes; silent marks or unverified live turns may record " +
        '"reader-recalled-one-relation" with `unverified` instead of closing a stuck-point).',
    });
  }

  if (input.mastery === "reader-recalled-one-relation" && !unverified) {
    issues.push({
      code: "missing-unverified",
      severity: "error",
      message:
        'Mastery level "reader-recalled-one-relation" is provisional/partial progress and requires ' +
        "`unverified`: record what has not yet been tested (e.g., applying on a new 2D example).",
    });
  }

  // Closing a stuck point: only on the reader's own words. An independent,
  // correct paraphrase (reader-recalled-one-relation, gaps in `unverified`) or
  // an application to a new case (verified-transfer), never the AI's
  // explanation or a bare "懂了", and only with a line the reader said cited.
  if ((input.resolves?.length ?? 0) > 0) {
    if (input.type !== "understood-concept" && input.type !== "can-explain") {
      issues.push({
        code: "invalid-resolves",
        severity: "error",
        message:
          "`resolves` closes a stuck point and goes only on an understood-concept or can-explain " +
          "observation recording what the reader produced.",
      });
    } else if (
      input.mastery !== "reader-recalled-one-relation" &&
      input.mastery !== "verified-transfer"
    ) {
      issues.push({
        code: "invalid-resolves",
        severity: "error",
        message:
          "`resolves` needs mastery \"reader-recalled-one-relation\" (they restated it correctly " +
          'in their own words, with `unverified`) or "verified-transfer" (they applied it to a new ' +
          'case). Your explanation, or their saying "懂了", closes nothing: leave `resolves` out.',
      });
    }
    if (input.hasReaderEvidence !== true) {
      issues.push({
        code: "invalid-resolves",
        severity: "error",
        message:
          "`resolves` needs the reader's own line as evidence: cite the transcript line where " +
          "they said it (messageIndices). Where there is no transcript to cite, record the " +
          "progress naming the stuck point's id in the body and leave `resolves` out.",
      });
    }
  }

  // Progress is not a stuck point. "已抓住……迁移尚待验证" filed as one stays
  // open forever and gets re-taught (open-stuck.ts reads the old ones as
  // covered). Checked on create only: an existing entry is not refused an
  // unrelated edit for how its summary was worded back then.
  if (
    input.type === "stuck-point" &&
    input.previousType === undefined &&
    recordsGraspedProgress(input.summary)
  ) {
    issues.push({
      code: "stuck-point-records-progress",
      severity: "error",
      message:
        "This summary records the reader getting it, so it is not a stuck point. Write an " +
        'understood-concept with mastery "reader-recalled-one-relation" and what is still ' +
        "untested in `unverified` (and the stuck point it answers in `resolves`, if there is " +
        "one). A stuck point is what they are still confused by.",
    });
  }

  const prose = `${input.summary}\n${input.body}`;
  if (
    input.type === "understood-concept" &&
    WEAK_MASTERY_PROSE_PATTERNS.some((re) => re.test(prose))
  ) {
    issues.push({
      code: "weak-mastery-evidence",
      severity: "error",
      message:
        "Cannot mark a concept as understood based solely on AI explanation, the reader saying " +
        '"懂了"/"got it", or parroting a formula form. Keep the stuck point open and record what ' +
        "remains unverified.",
    });
  }

  // Soft semantic warnings over summary, body, and analogy.
  const semanticWarnings = checkTextSemanticGuardrails(
    [input.summary, input.body, analogy].filter(Boolean).join("\n"),
    analogyBoundary,
  );
  issues.push(...semanticWarnings);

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
      severity: "error",
      message:
        `Cannot write a settled mastery statement with mastery "${input.mastery}". ` +
        'Saying "懂了"/"got it" or parroting a formula is not mastery; omit settled mastery or ' +
        'mark partial progress as "reader-recalled-one-relation" with `unverified`.',
    });
  }

  if (input.mastery === "reader-recalled-one-relation" && !unverified) {
    issues.push({
      code: "missing-unverified",
      severity: "error",
      message:
        'Mastery level "reader-recalled-one-relation" requires `unverified`: state what remains ' +
        "untested before saving.",
    });
  }

  if (input.kind === "known" && WEAK_MASTERY_PROSE_PATTERNS.some((re) => re.test(text))) {
    issues.push({
      code: "weak-mastery-evidence",
      severity: "error",
      message:
        "Cannot write a known mastery statement justified solely by AI explanation, the reader " +
        'saying "懂了"/"got it", or formula parroting.',
    });
  }

  issues.push(...checkTextSemanticGuardrails(text, boundary));
  return issues;
}
