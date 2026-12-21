// Unit tests for Top 2: reliable mastery grading, cross-thread concept/symbol
// continuity & effective-analogy recall, semantic guardrails, and backward
// compatibility with persisted observation/statement files — including
// regression tests for all 6 Astra Max audit blockers. Run: bun test.

import { expect, test } from "bun:test";
import { FileObservationAdapter } from "../../src/memory/observations/adapter";
import {
  DEFAULT_CONTINUITY_CHAR_BUDGET,
  conceptAnchorsForBook,
  effectiveAnalogiesForBook,
  provisionalProgressByStuckId,
} from "../../src/memory/observations/continuity";
import { buildDistillSystemPrompt } from "../../src/memory/observations/distill";
import { localDate, parseObservation, serializeObservation } from "../../src/memory/observations/files";
import {
  checkTextSemanticGuardrails,
  validateObservationWrite,
  validateStatementWrite,
} from "../../src/memory/observations/guardrails";
import { openStuckPoints } from "../../src/memory/observations/open-stuck";
import { rankObservations } from "../../src/memory/observations/recall";
import { buildRetellDistillSystemPrompt } from "../../src/memory/observations/retell";
import { observationPromptSection } from "../../src/memory/observations/select";
import { ObservationFileStore } from "../../src/memory/observations/store";
import { buildObservationTools } from "../../src/memory/observations/tools";
import type { TranscriptLine } from "../../src/memory/observations/transcript";
import type { Observation } from "../../src/memory/observations/types";
import { memorySectionWithIds } from "../../src/memory/live/memory-section";
import { readerStatementSection } from "../../src/memory/statements/section";
import { createStatementStore, STATEMENTS_FILE } from "../../src/memory/statements/store";
import { buildStatementTools } from "../../src/memory/statements/tools";
import type { Statement } from "../../src/memory/statements/types";
import { validateProposals } from "../../src/memory/dream/proposals";
import { DREAM_SYSTEM_PROMPT } from "../../src/memory/dream/run";
import { materializeDream } from "../../src/memory/dream/materialize";
import { mergeFile } from "../../src/platform/sync/merge";
import {
  observation as makeObs,
  statement as makeStmt,
} from "../support/memory-fixtures";
import { toolText } from "../support/tool-text";
import { JULY_17, makeFakeFs } from "./fakefs";

const BOOK = "book-linalg";
const OTHER_BOOK = "book-other";
const STUCK_ID = "m-1111111111111111";

function transcriptLines(...specs: ["user" | "ai", string][]): TranscriptLine[] {
  return specs.map(([role, anchor], i) => ({
    index: i + 1,
    anchor,
    date: "2026-12-10",
    role,
    text: role === "user" ? "reader turn" : "ai turn",
  }));
}

// --- 1. Strict mastery grading, legacy compat & reader-evidence check ---

test("weak, provisional, or unrecognized mastery levels do not close a stuck point; verified-transfer does", () => {
  const stuck = makeObs({
    id: STUCK_ID,
    type: "stuck-point",
    bookId: BOOK,
    summary: "Confused why similarity transform needs A on the right (A⁻¹TA)",
    created: "2026-12-10",
    updated: "2026-12-10",
  });

  const explained = makeObs({
    id: "m-2222222222222222",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "explained-to-reader",
    body: `Explained ${STUCK_ID} again.`,
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  expect(openStuckPoints([stuck, explained], BOOK)).toEqual([stuck]);

  const saidGotIt = makeObs({
    id: "m-3333333333333333",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "reader-said-understood",
    body: `Reader said 懂了 and repeated A⁻¹TA for ${STUCK_ID}.`,
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  expect(openStuckPoints([stuck, saidGotIt], BOOK)).toEqual([stuck]);

  const partial = makeObs({
    id: "m-4444444444444444",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "reader-recalled-one-relation",
    summary: "Explained that physical position stays invariant under basis change",
    unverified: "Applying A⁻¹TA on a new 2D example to explain why the matrix changes",
    body: `Partial progress on ${STUCK_ID}: physical position stays invariant.`,
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  expect(openStuckPoints([stuck, partial], BOOK)).toEqual([stuck]);

  // Unknown mastery enum parsed from disk NEVER gets legacy closing eligibility.
  const unknownEnum = parseObservation(
    [
      "---",
      "id: m-7777777777777777",
      "type: understood-concept",
      "created: 2026-12-10",
      "updated: 2026-12-10",
      "summary: Unknown mastery enum",
      `book: ${BOOK}`,
      "mastery: future-unknown-level",
      "---",
      "",
      `Mentions ${STUCK_ID}.`,
      "",
    ].join("\n"),
  )!;
  expect(unknownEnum.mastery).toBeUndefined();
  expect(unknownEnum.masteryUnknown).toBe("future-unknown-level");
  expect(openStuckPoints([stuck, unknownEnum], BOOK)).toEqual([stuck]);
  // Re-serializing preserves the unknown value rather than erasing it on sync.
  expect(serializeObservation(unknownEnum)).toContain("mastery: future-unknown-level");

  const progress = provisionalProgressByStuckId([stuck, partial], BOOK);
  expect(progress.get(STUCK_ID)).toEqual({
    stuckId: STUCK_ID,
    observationId: "m-4444444444444444",
    mastery: "reader-recalled-one-relation",
    summary: "Explained that physical position stays invariant under basis change",
    unverified: "Applying A⁻¹TA on a new 2D example to explain why the matrix changes",
    updated: "2026-12-10",
  });

  const transferred = makeObs({
    id: "m-5555555555555555",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "verified-transfer",
    body: `Reader applied ${STUCK_ID} accurately on a new 2D shear example.`,
    created: "2026-12-11",
    updated: "2026-12-11",
  });
  expect(openStuckPoints([stuck, partial, unknownEnum, transferred], BOOK)).toEqual([]);
});

test("legacy pre-mastery understood-concept (no mastery key) still closes a stuck point", () => {
  const stuck = makeObs({ id: STUCK_ID, bookId: BOOK, created: "2026-08-01" });
  const legacy = makeObs({
    id: "m-6666666666666666",
    type: "understood-concept",
    bookId: BOOK,
    body: `Resolved ${STUCK_ID}.`,
    created: "2026-08-02",
  });
  expect(legacy.mastery).toBeUndefined();
  expect(legacy.masteryUnknown).toBeUndefined();
  expect(openStuckPoints([stuck, legacy], BOOK)).toEqual([]);
});

test("new observation_update writes require explicit mastery and reader evidence for verified-transfer", async () => {
  const { fs } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapter = new FileObservationAdapter(store, "topic-1");
  const stuck = await adapter.retain({
    type: "stuck-point",
    bookId: BOOK,
    summary: "Stuck on A⁻¹TA",
    body: "Asked why A is on the right.",
  });

  // Transcript with line [1] AI only, line [2] reader (user).
  const tools = buildObservationTools(adapter, {
    bookId: BOOK,
    messageLines: transcriptLines(["ai", "t:10"], ["user", "t:20"]),
    requireAnchor: true,
  });
  const write = tools.find((t) => t.name === "observation_update")!;

  // 1. Omitting `mastery` on understood-concept is refused (cannot silently close).
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Understood A⁻¹TA",
      body: `Resolved ${stuck.id}.`,
      messageIndices: [2],
    }),
  ).rejects.toThrow(/explicit `mastery`/);

  // 2. AI-only evidence for `verified-transfer` is refused (Astra Max blocker #1).
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      mastery: "verified-transfer",
      summary: "Understood A⁻¹TA",
      body: `Resolved ${stuck.id}.`,
      messageIndices: [1],
    }),
  ).rejects.toThrow(/reader \(user\) evidence/i);

  // Stuck point is STILL open!
  expect(openStuckPoints(await store.list(), BOOK).map((o) => o.id)).toEqual([stuck.id]);

  // 3. Marks-only / live mount without reader evidence refuses verified-transfer,
  //    but allows provisional `reader-recalled-one-relation` with `unverified`.
  const liveTools = buildObservationTools(adapter, { bookId: BOOK });
  const liveWrite = liveTools.find((t) => t.name === "observation_update")!;
  await expect(
    liveWrite.execute({
      action: "create",
      type: "understood-concept",
      mastery: "verified-transfer",
      summary: "Understood A⁻¹TA",
      body: `Resolved ${stuck.id}.`,
    }),
  ).rejects.toThrow(/reader \(user\) evidence/i);

  await liveWrite.execute({
    action: "create",
    type: "understood-concept",
    mastery: "reader-recalled-one-relation",
    unverified: "Applying on a new 2D shear example",
    summary: "Explained physical point invariance",
    body: `Partial progress on ${stuck.id}.`,
  });
  expect(openStuckPoints(await store.list(), BOOK).map((o) => o.id)).toEqual([stuck.id]);

  // 4. Transcript-backed `verified-transfer` citing user line [2] succeeds and closes stuck point.
  await write.execute({
    action: "create",
    type: "understood-concept",
    mastery: "verified-transfer",
    summary: "Applied A⁻¹TA on a new 2D shear example",
    body: `Reader solved a fresh 2D shear basis-change example, closing ${stuck.id}.`,
    messageIndices: [2],
  });
  expect(openStuckPoints(await store.list(), BOOK)).toEqual([]);
});

// --- 2. Block in-place `update` bypass & cross-topic `update` ---

test("in-place update cannot downgrade a stuck-point with partial mastery or cross topics", async () => {
  const { fs } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapterA = new FileObservationAdapter(store, "topic-a");
  const adapterB = new FileObservationAdapter(store, "topic-b");
  const stuckA = await adapterA.retain({
    type: "stuck-point",
    bookId: BOOK,
    summary: "Stuck on A⁻¹TA",
    body: "Confused about right-multiplication by A.",
  });
  const obsB = await adapterB.retain({
    type: "belief",
    bookId: OTHER_BOOK,
    summary: "Topic B observation",
    body: "Lives in topic B.",
  });

  const toolsA = buildObservationTools(adapterA, {
    bookId: BOOK,
    messageLines: transcriptLines(["ai", "t:10"], ["user", "t:20"]),
    otherTopics: async () => [{ topicId: "topic-b", topicName: "Topic B", entries: await adapterB.listObservations() }],
  });
  const writeA = toolsA.find((t) => t.name === "observation_update")!;

  // Astra Max blocker #2: in-place conversion with partial mastery MUST be refused.
  await expect(
    writeA.execute({
      action: "update",
      id: stuckA.id,
      type: "understood-concept",
      mastery: "reader-recalled-one-relation",
      unverified: "尚未验证迁移",
    }),
  ).rejects.toThrow(/Cannot convert a stuck-point/);

  // Omitted mastery on in-place conversion MUST also be refused.
  await expect(
    writeA.execute({
      action: "update",
      id: stuckA.id,
      type: "understood-concept",
    }),
  ).rejects.toThrow(/Cannot convert a stuck-point/);

  // AI-only evidence on in-place conversion to verified-transfer MUST also be refused.
  await expect(
    writeA.execute({
      action: "update",
      id: stuckA.id,
      type: "understood-concept",
      mastery: "verified-transfer",
      messageIndices: [1],
    }),
  ).rejects.toThrow(/reader \(user\) evidence/i);

  // Stuck point is untouched and still open.
  expect(openStuckPoints(await store.list("topic-a"), BOOK).map((o) => o.id)).toEqual([stuckA.id]);

  // Cross-topic update is refused cleanly without touching topic B.
  const crossRes = toolText(
    await writeA.execute({
      action: "update",
      id: obsB.id,
      summary: "Hijacked",
    }),
  );
  expect(crossRes).toContain('topic "Topic B"');
  expect((await store.get(obsB.id))?.summary).toBe("Topic B observation");

  // Defense in depth: even if store.update converted a stuck-point directly to
  // understood-concept with partial mastery, openStuckPoints STILL keeps it open.
  await store.update(stuckA.id, {
    type: "understood-concept",
    mastery: "reader-recalled-one-relation",
    unverified: "2D transfer unverified",
  });
  expect(openStuckPoints(await store.list("topic-a"), BOOK).map((o) => o.id)).toEqual([stuckA.id]);
});

// --- 3. Semantic guardrails: Astra Max's 6 exact regex regression cases + soft warnings ---

test("semantic prose guardrails fix all 6 Astra Max cases and act as soft warnings (never hard-blocking valid math)", async () => {
  // 1. "高维抵消不了" -> flagged as overbroad-generalization warning.
  expect(checkTextSemanticGuardrails("高维抵消不了").map((i) => [i.code, i.severity])).toEqual([
    ["overbroad-generalization", "warning"],
  ]);

  // 2. "高维抵消不了，是因为不可交换" -> "不可交换" must NOT falsely match "可交换"!
  expect(
    checkTextSemanticGuardrails("高维抵消不了，是因为不可交换").map((i) => i.code),
  ).toEqual(["overbroad-generalization"]);

  // 3. "二维及以上相似变换不可能保持原矩阵不变" -> flagged.
  expect(
    checkTextSemanticGuardrails("二维及以上相似变换不可能保持原矩阵不变").map((i) => i.code),
  ).toEqual(["overbroad-generalization"]);

  // 4. "投影方差就是总方差" -> flagged as quantity-conflation warning.
  expect(checkTextSemanticGuardrails("投影方差就是总方差").map((i) => [i.code, i.severity])).toEqual([
    ["quantity-conflation", "warning"],
  ]);

  // 5. "投影方差就是总方差。不是在问别的问题。" -> unrelated negation in sentence 2 must NOT exempt sentence 1!
  expect(
    checkTextSemanticGuardrails("投影方差就是总方差。不是在问别的问题。").map((i) => i.code),
  ).toEqual(["quantity-conflation"]);

  // 6. Valid mathematical identity MUST NOT be flagged at all!
  expect(
    checkTextSemanticGuardrails("总方差在任一正交归一基下等于各方向的投影方差之和"),
  ).toEqual([]);

  // Properly bounded statements and explicit misconception contrasts pass with 0 warnings.
  expect(
    checkTextSemanticGuardrails("高维一般无法抵消，当且仅当 AT = TA 时 A⁻¹TA = T（例如 T = 3I）。"),
  ).toEqual([]);
  expect(
    checkTextSemanticGuardrails("读者曾误把投影方差当作总方差；总方差不随旋转变化。"),
  ).toEqual([]);

  // Tool behavior: soft warnings attach to output text instead of hard-blocking valid prose,
  // while structural contract errors still hard-reject.
  const { fs } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapter = new FileObservationAdapter(store, "topic-1");
  const [write] = buildObservationTools(adapter, {
    bookId: BOOK,
    messageLines: transcriptLines(["user", "t:10"]),
  }).filter((t) => t.name === "observation_update");

  const validMathRes = toolText(
    await write.execute({
      action: "create",
      type: "understood-concept",
      mastery: "verified-transfer",
      summary: "总方差在任一正交归一基下等于各方向的投影方差之和",
      body: "读者用两个正交方向验证了 4.88 + 7.12 = 12。",
      messageIndices: [1],
    }),
  );
  expect(validMathRes).toContain("Created m-");
  expect(validMathRes).not.toContain("Semantic check warning");

  const warnedRes = toolText(
    await write.execute({
      action: "create",
      type: "belief",
      summary: "高维抵消不了，是因为不可交换",
      body: "读者认为矩阵相乘不可交换所以高维抵消不了。",
      messageIndices: [1],
    }),
  );
  expect(warnedRes).toContain("Created m-");
  expect(warnedRes).toContain("Semantic check warning");

  // Structural contract violations remain hard errors:
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      mastery: "reader-recalled-one-relation",
      summary: "Missing unverified",
      body: "Partial recall.",
      messageIndices: [1],
    }),
  ).rejects.toThrow(/unverified/);

  await expect(
    write.execute({
      action: "create",
      type: "belief",
      summary: "Missing analogy boundary",
      body: "Ruler analogy worked.",
      analogy: "1D dual-ruler",
      messageIndices: [1],
    }),
  ).rejects.toThrow(/analogyBoundary/);
});

// --- 4. `same-as` never silently drops new fields ---

test("same-as refuses calls carrying mastery, unverified, analogy, analogyBoundary, or conceptAnchors", async () => {
  const { fs } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapter = new FileObservationAdapter(store, "topic-1");
  const existing = await adapter.retain({
    type: "stuck-point",
    bookId: BOOK,
    summary: "Stuck on A⁻¹TA",
    body: "Initial confusion.",
  });

  const [write] = buildObservationTools(adapter, {
    bookId: BOOK,
    messageLines: transcriptLines(["user", "t:10"]),
    requireAnchor: true,
    relations: {
      observations: [existing.id],
      statements: [],
      addEvidence: async () => {},
      addContradiction: async () => {},
    },
  }).filter((t) => t.name === "observation_update");

  // Astra Max blocker #4: must throw rather than silently discarding new metadata.
  await expect(
    write.execute({
      action: "same-as",
      observation: 1,
      messageIndices: [1],
      analogy: "1D dual-ruler",
      analogyBoundary: "A⁻¹TA = T iff AT = TA",
      mastery: "verified-transfer",
    }),
  ).rejects.toThrow(/same-as only adds evidence/);

  await expect(
    write.execute({
      action: "same-as",
      observation: 1,
      messageIndices: [1],
      unverified: "2D case",
    }),
  ).rejects.toThrow(/same-as only adds evidence/);

  await expect(
    write.execute({
      action: "same-as",
      observation: 1,
      messageIndices: [1],
      conceptAnchors: [{ kind: "math", symbol: "U", object: "eigenvector matrix", role: "new axes" }],
    }),
  ).rejects.toThrow(/same-as only adds evidence/);

  // Pure evidence append without metadata succeeds.
  const ok = toolText(
    await write.execute({
      action: "same-as",
      observation: 1,
      messageIndices: [1],
    }),
  );
  expect(ok).toContain(`Added evidence to ${existing.id}`);
});

// --- 5. Tightened dream/proposals.ts ---

test("dream proposals reject partial reader-recalled-one-relation for known and enforce evidence checks on support", () => {
  const obsPartial1 = makeObs({
    id: "m-1000000000000001",
    type: "understood-concept",
    mastery: "reader-recalled-one-relation",
    unverified: "待换例",
    created: "2026-12-09",
    updated: "2026-12-09",
  });
  const obsPartial2 = makeObs({
    id: "m-1000000000000002",
    type: "understood-concept",
    mastery: "reader-recalled-one-relation",
    unverified: "待换例",
    created: "2026-12-11",
    updated: "2026-12-11",
  });
  const obsStrong1 = makeObs({
    id: "m-1000000000000003",
    type: "understood-concept",
    mastery: "verified-transfer",
    created: "2026-12-10",
    updated: "2026-12-10",
    analogy: "1D dual-ruler",
    analogyBoundary: "A⁻¹TA = T iff AT = TA",
  });
  const obsStrong2 = makeObs({
    id: "m-1000000000000004",
    type: "understood-concept",
    mastery: "verified-transfer",
    created: "2026-12-12",
    updated: "2026-12-12",
  });
  const obsBelief = makeObs({
    id: "m-1000000000000005",
    type: "belief",
    created: "2026-12-13",
    updated: "2026-12-13",
  });
  const knownStmt = makeStmt({ id: "s-known-1", kind: "known", text: "Understands similarity transforms" });

  const candidates = {
    observations: [obsPartial1, obsPartial2, obsStrong1, obsStrong2, obsBelief],
    statements: [knownStmt],
  };

  const materialized = materializeDream(candidates);
  expect(materialized.text).toContain("mastery=reader-recalled-one-relation");
  expect(materialized.text).toContain("analogy=1D dual-ruler [boundary: A⁻¹TA = T iff AT = TA]");

  const validated = validateProposals(
    [
      // Astra Max blocker #5: two partial recalls on 2 different days MUST be dropped!
      { action: "state", kind: "known", text: "Mastered all similarity transform formulas", evidence: [1, 2] },
      // Supporting a known statement with partial recall MUST be dropped!
      { action: "support", statement: 1, evidence: [1] },
      // Supporting a known statement with a belief MUST be dropped!
      { action: "support", statement: 1, evidence: [5] },
      // Valid state backed by 2 verified-transfer observations on 2 days is accepted!
      { action: "state", kind: "known", text: "Understands similarity transforms; A⁻¹TA = T iff AT = TA", evidence: [3, 4] },
      // Valid support backed by verified-transfer is accepted!
      { action: "support", statement: 1, evidence: [3] },
    ],
    candidates,
  );
  expect(validated.accepted).toHaveLength(2);
  expect(validated.dropped).toBe(3);
  expect(validated.accepted[0].action).toBe("state");
  expect(validated.accepted[1].action).toBe("support");
});

// --- 6. Case-preserving math symbols & relevance-filtered, tightly-capped continuity ---

test("math symbols preserve case (U matrix vs u vector) and continuity is relevance-filtered and budget-capped", () => {
  const stuck = makeObs({
    id: STUCK_ID,
    type: "stuck-point",
    bookId: BOOK,
    summary: "Stuck on PCA notation U vs u",
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  const linkedObs = makeObs({
    id: "m-2222222222222222",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "reader-recalled-one-relation",
    summary: "Distinguished matrix U from single eigenvector u",
    unverified: "Applying XU = Z on a new dataset",
    analogy: "1D dual-ruler stick stretched 3x",
    analogyBoundary: "A⁻¹TA = T iff AT = TA",
    body: `Partial progress on ${STUCK_ID}.`,
    conceptAnchors: [
      { kind: "math", symbol: "U", object: "matrix of orthogonal eigenvectors", role: "columns provide new axes (XU = Z)", source: "p.41" },
      { kind: "math", symbol: "u", object: "single unit eigenvector", role: "one projection direction (uᵀΣu)", source: "p.41" },
    ],
    created: "2026-12-10",
    updated: "2026-12-11",
  });
  const unrelatedObs = makeObs({
    id: "m-3333333333333333",
    type: "belief",
    bookId: BOOK,
    summary: "Unrelated chapter 9 analogy",
    body: "Completely unrelated chapter.",
    analogy: "Unrelated ch9 analogy",
    analogyBoundary: "Only for ch9",
    conceptAnchors: [
      { kind: "math", symbol: "L", object: "Lagrangian", role: "constrained optimization", source: "p.210" },
    ],
    updated: "2026-12-12",
  });

  // Case sensitivity: BOTH `U` and `u` are preserved (Astra Max blocker #6).
  const bookAnchors = conceptAnchorsForBook([linkedObs], BOOK);
  expect(bookAnchors.map((a) => (a.anchor.kind === "math" ? a.anchor.symbol : ""))).toEqual(["U", "u"]);

  // Relevant turn (stuck is open -> linkedObs mentions stuck -> surfaces U, u, and dual-ruler;
  // unrelatedObs is NOT referenced by open or snapshot -> excluded!).
  const { text, shown } = memorySectionWithIds({
    statements: [],
    anchor: {
      observations: [stuck, linkedObs, unrelatedObs],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: true,
  });
  expect(text).toContain("1D dual-ruler stick stretched 3x | Boundary: A⁻¹TA = T iff AT = TA");
  // The boundary guides how the analogy is used; it is not a reply section.
  expect(text).toContain(
    "Working analogies (don't stretch one past its boundary; no need to restate it to the reader):",
  );
  expect(text).toContain("u — single unit eigenvector");
  expect(text).not.toContain("Unrelated ch9 analogy");
  expect(text).not.toContain("Lagrangian");
  expect(shown).toEqual([STUCK_ID, "m-2222222222222222"]);

  // With no open stuck points and empty snapshot, ZERO continuity lines are dumped unconditionally.
  const quiet = memorySectionWithIds({
    statements: [],
    anchor: {
      observations: [unrelatedObs],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(quiet.text).toBe("");
  expect(quiet.shown).toEqual([]);

  // Even when many anchors are relevant, continuity block respects DEFAULT_CONTINUITY_CHAR_BUDGET.
  const manyAnchors = makeObs({
    id: "m-4444444444444444",
    type: "belief",
    bookId: BOOK,
    body: `Linked to ${STUCK_ID}.`,
    analogy: "A".repeat(160),
    analogyBoundary: "B".repeat(160),
    conceptAnchors: Array.from({ length: 10 }, (_, idx) => ({
      kind: "math" as const,
      symbol: `S${idx}`,
      object: `object number ${idx} with long description`,
      role: `computational role number ${idx} with extra explanation`,
    })),
    updated: "2026-12-13",
  });
  const capped = memorySectionWithIds({
    statements: [],
    anchor: {
      observations: [stuck, manyAnchors],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  const continuityPart = capped.text.split("\n\n")[1] ?? "";
  expect(continuityPart.length).toBeLessThanOrEqual(DEFAULT_CONTINUITY_CHAR_BUDGET + 80);

  // BM25 recall still finds unrelated observations on demand when searched.
  expect(rankObservations([linkedObs, unrelatedObs], "Lagrangian", 5)[0]?.entry.id).toBe(
    "m-3333333333333333",
  );
});

// --- 7. Serialization, sync merge, statements backward-compat & prompt alignment ---

test("frontmatter round-trips all fields, survives sync merge, and legacy files stay byte-identical", () => {
  const entry: Observation = {
    id: "m-1a2b3c4d1a2b3c4d",
    type: "understood-concept",
    summary: "1D dual-ruler intuition clarified input/output unit conversion",
    body: "Reader saw why input and output both need unit conversion.",
    created: "2026-12-10",
    updated: "2026-12-10",
    bookId: BOOK,
    anchors: { annotationIds: ["ann-1"], messageIds: ["t1:100"] },
    mastery: "reader-recalled-one-relation",
    unverified: "Explaining why a 2D matrix changes under basis change on a fresh example",
    analogy: "1D dual-ruler: stretching a stick 3x gives the same 3x ratio",
    analogyBoundary: "In higher dims A⁻¹TA = T iff AT = TA (e.g. T = 3I commutes)",
    conceptAnchors: [
      { kind: "math", symbol: "Σ", object: "covariance matrix", role: "spread across directions", source: "p.34" },
      { kind: "paper", aspect: "limitation", label: "Linear projection", detail: "Assumes linear principal subspace", source: "Sec 4" },
    ],
  };

  const serialized = serializeObservation(entry);
  expect(parseObservation(serialized)).toEqual(entry);

  const local = serializeObservation({ ...entry, body: "Updated body." });
  const remote = serializeObservation({ ...entry, summary: "Refined summary" });
  const enc = (s: string) => new TextEncoder().encode(s);
  const merged = mergeFile({
    path: "observations/m-1a2b3c4d1a2b3c4d.md",
    base: enc(serialized),
    local: enc(local),
    remote: enc(remote),
  });
  expect(merged.contested).toBe(false);
  const reparsed = parseObservation(new TextDecoder().decode(merged.merged));
  expect(reparsed?.conceptAnchors).toEqual(entry.conceptAnchors);

  const legacyText = [
    "---",
    "id: m-aaaa1111bbbb2222",
    "type: stuck-point",
    "created: 2026-07-17",
    "updated: 2026-07-17",
    "summary: Stuck on eigenvalues",
    "---",
    "",
    "Body text.",
    "",
  ].join("\n");
  expect(serializeObservation(parseObservation(legacyText)!)).toBe(legacyText);
});

test("statement_write enforces structural mastery errors, surfaces soft semantic warnings, and keeps legacy JSON compat", async () => {
  const files = new Map<string, string>();
  const legacyStatement: Statement = {
    id: "s-0000000000000001",
    kind: "profile",
    text: "Prefers plain language before matrices",
    author: "reader",
    evidence: ["t-0000000000000001@thread-1:1700000000000"],
    contradictedBy: [],
    established: "2026-08-01",
    lastSupported: "2026-08-01",
  };
  files.set(STATEMENTS_FILE, JSON.stringify({ statements: [legacyStatement] }));

  let minted = 1;
  const store = createStatementStore({
    async read(p) {
      return files.get(p) ?? null;
    },
    async write(p, c) {
      files.set(p, c);
    },
    async observationDates() {
      return null;
    },
    newId: () => `s-${String(++minted).padStart(16, "0")}`,
  });

  const ts = new Date("2026-12-12T10:00:00Z").getTime();
  const [tool] = buildStatementTools({
    store,
    message: { id: "t-1234567890abcdef", role: "user", ts },
    threadId: "thread-2",
  });

  // Structural errors hard-reject:
  await expect(
    tool.execute({ kind: "known", text: "Understands similarity transforms", mastery: "reader-said-understood" }),
  ).rejects.toThrow(/reader-said-understood/);
  await expect(
    tool.execute({ kind: "known", text: "Understands one relation", mastery: "reader-recalled-one-relation" }),
  ).rejects.toThrow(/unverified/);

  // Soft semantic warning does not block writing, but flags the over-broad claim in tool output.
  const warned = toolText(
    await tool.execute({ kind: "known", text: "一维刚好约掉只是特例，高维抵消不了" }),
  );
  expect(warned).toContain("Semantic check warning");

  // Properly bounded statement writes cleanly without warning.
  const clean = toolText(
    await tool.execute({
      kind: "known",
      text: "一维双尺子帮助理解换基时输入输出都要换算",
      mastery: "reader-recalled-one-relation",
      unverified: "能否在新的二维例子里解释矩阵为何变化",
      boundary: "高维当且仅当 AT = TA 时 A⁻¹TA = T（如 T = 3I 仍可约掉）",
    }),
  );
  expect(clean).not.toContain("Semantic check warning");

  const all = await store.listStatements();
  expect(all[0]).toEqual(legacyStatement);
  expect(all[2].established).toBe(localDate(ts));
  expect(readerStatementSection(all)).toContain("boundary: 高维当且仅当 AT = TA");
});

test("prompts stay aligned on stuck recovery, mastery rigor, and guardrails", () => {
  const selectSection = observationPromptSection(
    "- [stuck-point] stuck on A⁻¹TA (updated 2026-12-10, id m-1111111111111111)",
    true,
  );
  expect(selectSection).toContain("keep the same example");
  expect(selectSection).toContain("lower the dimensionality");
  expect(selectSection).toContain("test their hypothesis");
  expect(selectSection).toContain("stated validity boundary");

  const distillPrompt = buildDistillSystemPrompt({
    topicName: "Linear Algebra",
    bookId: BOOK,
    bookName: "Math for ML",
    threadId: "t-1",
    annotationId: "ann-1",
    page: 34,
    markedText: "T_A = A⁻¹TA",
    messages: [],
    indexText: "",
    dates: { first: "2026-12-10", last: "2026-12-10" },
  });
  expect(distillPrompt).toContain("verified-transfer");
  expect(distillPrompt).toContain("analogyBoundary");
  expect(distillPrompt).toContain("conceptAnchors");

  const retellPrompt = buildRetellDistillSystemPrompt({
    topicName: "Linear Algebra",
    retellName: "Retell ch2",
    materials: ["Math for ML"],
    threadId: "t-2",
    messages: [],
    earlier: 0,
    indexText: "",
    dates: { first: "2026-12-11", last: "2026-12-11" },
  });
  expect(retellPrompt).toContain("verified-transfer");
  expect(retellPrompt).toContain("keep the stuck-point open");

  expect(DREAM_SYSTEM_PROMPT).toContain("explained-to-reader");
  expect(validateStatementWrite({ kind: "known", text: "Not familiar with symbolic regression" })).toEqual([]);
  expect(
    validateObservationWrite({
      type: "stuck-point",
      summary: "Reader wrongly thought total variance varies with projection angle",
      body: "Confused projected variance with total variance.",
    }),
  ).toEqual([]);
  expect(effectiveAnalogiesForBook([], BOOK)).toEqual([]);
});
