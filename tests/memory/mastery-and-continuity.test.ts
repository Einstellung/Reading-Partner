// Unit tests for Top 2: reliable mastery grading, cross-thread concept/symbol
// continuity & effective-analogy recall, semantic guardrails, and backward
// compatibility with persisted observation/statement files. Run: bun test.

import { expect, test } from "bun:test";
import { FileObservationAdapter } from "../../src/memory/observations/adapter";
import {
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

// --- 1. Reliable mastery grading & openStuckPoints ---

test("weak or provisional mastery levels do not close a stuck point; verified-transfer does", () => {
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

  // Provisional progress is attached so the next turn sees what clicked and what stays unverified.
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
  expect(openStuckPoints([stuck, partial, transferred], BOOK)).toEqual([]);
});

test("legacy understood-concept without mastery field still closes a stuck point", () => {
  const stuck = makeObs({ id: STUCK_ID, bookId: BOOK, created: "2026-08-01" });
  const legacy = makeObs({
    id: "m-6666666666666666",
    type: "understood-concept",
    bookId: BOOK,
    body: `Resolved ${STUCK_ID}.`,
    created: "2026-08-02",
  });
  expect(legacy.mastery).toBeUndefined();
  expect(openStuckPoints([stuck, legacy], BOOK)).toEqual([]);
});

// --- 2. Serialization, parsing, sync merge & backward compatibility ---

test("observation frontmatter round-trips mastery, unverified, analogy, boundary, and conceptAnchors", () => {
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
    analogy: "1D dual-ruler: stretching a stick 3x gives the same 3x ratio in meters or 2m ticks",
    analogyBoundary: "In higher dims A⁻¹TA = T iff AT = TA (e.g. T = 3I commutes); 1D explains input/output conversion, not non-commutativity",
    conceptAnchors: [
      { kind: "math", symbol: "Σ", object: "covariance matrix of centered data X", role: "measures spread across directions to find axes U", source: "p.34" },
      { kind: "paper", aspect: "limitation", label: "Linear projection only", detail: "Assumes variance aligns with linear principal subspaces", source: "Sec 4" },
    ],
  };

  const serialized = serializeObservation(entry);
  expect(serialized).toContain("mastery: reader-recalled-one-relation");
  expect(serialized).toContain("analogy-boundary: In higher dims");
  expect(serialized).toContain("concept-anchors: [");
  expect(parseObservation(serialized)).toEqual(entry);

  // Survives three-way sync merge alongside concurrent body edit.
  const local = serializeObservation({ ...entry, body: "Updated body after follow-up." });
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
  expect(reparsed?.analogy).toBe(entry.analogy);
  expect(reparsed?.analogyBoundary).toBe(entry.analogyBoundary);
  expect(reparsed?.conceptAnchors).toEqual(entry.conceptAnchors);
});

test("legacy observation files parse cleanly and tolerate malformed new keys", () => {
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
  const parsed = parseObservation(legacyText);
  expect(parsed).not.toBeNull();
  expect(parsed?.mastery).toBeUndefined();
  expect(parsed?.analogy).toBeUndefined();
  expect(parsed?.conceptAnchors).toBeUndefined();
  expect(serializeObservation(parsed!)).toBe(legacyText);

  const tolerantText = [
    "---",
    "id: m-aaaa1111bbbb2222",
    "type: belief",
    "created: 2026-07-17",
    "updated: 2026-07-17",
    "summary: Tolerant parse",
    "mastery: unknown-level",
    "concept-anchors: not-valid-json",
    "---",
    "",
    "Still parses.",
    "",
  ].join("\n");
  const tolerant = parseObservation(tolerantText);
  expect(tolerant).not.toBeNull();
  expect(tolerant?.mastery).toBeUndefined();
  expect(tolerant?.conceptAnchors).toBeUndefined();
});

// --- 3. Cross-thread continuity & recall ---

test("book-scoped analogies (with boundary) and math/paper concept anchors surface in memorySection and recall", () => {
  const stuck = makeObs({
    id: STUCK_ID,
    type: "stuck-point",
    bookId: BOOK,
    summary: "Stuck on similarity transform A⁻¹TA",
    created: "2026-12-10",
    updated: "2026-12-10",
  });
  const analogyObs = makeObs({
    id: "m-2222222222222222",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "reader-recalled-one-relation",
    summary: "Understood input/output unit conversion via dual ruler",
    unverified: "Applying on a new 2D non-commuting example",
    analogy: "1D dual-ruler stick stretched 3x",
    analogyBoundary: "A⁻¹TA = T iff AT = TA; scalar T = 3I commutes even in higher dims",
    body: `Partial breakthrough on ${STUCK_ID}.`,
    conceptAnchors: [
      { kind: "math", symbol: "X", object: "centered data matrix", role: "raw points to be projected", source: "p.40" },
      { kind: "math", symbol: "Σ", object: "covariance matrix", role: "captures spread to compute U", source: "p.40" },
      { kind: "math", symbol: "U", object: "orthogonal eigenvectors of Σ", role: "provides new coordinate axes (XU = Z)", source: "p.41" },
    ],
    created: "2026-12-10",
    updated: "2026-12-11",
  });
  // Unbounded analogy on disk (e.g. edited manually) must NOT be surfaced in continuity.
  const unboundedAnalogy = makeObs({
    id: "m-3333333333333333",
    type: "belief",
    bookId: BOOK,
    analogy: "Unbounded analogy",
    body: "No boundary.",
    updated: "2026-12-12",
  });
  // Paper anchors on another book stay scoped to that book.
  const paperObs = makeObs({
    id: "m-4444444444444444",
    type: "belief",
    bookId: OTHER_BOOK,
    conceptAnchors: [
      { kind: "paper", aspect: "problem", label: "Long-context decay", detail: "Attention dilutes over long spans" },
      { kind: "paper", aspect: "assumption", label: "Sparse retrieval", detail: "Key facts remain top-k retrievable" },
      { kind: "paper", aspect: "method", label: "Two-stage index", detail: "Coarse filter then fine rerank" },
      { kind: "paper", aspect: "evidence", label: "Needle-in-haystack", detail: "96% recall at 128k tokens" },
      { kind: "paper", aspect: "limitation", label: "Multi-hop reasoning", detail: "Fails when evidence spans 4+ hops" },
    ],
    updated: "2026-12-12",
  });

  expect(effectiveAnalogiesForBook([stuck, analogyObs, unboundedAnalogy, paperObs], BOOK)).toEqual([
    {
      analogy: "1D dual-ruler stick stretched 3x",
      boundary: "A⁻¹TA = T iff AT = TA; scalar T = 3I commutes even in higher dims",
      observationId: "m-2222222222222222",
      updated: "2026-12-11",
    },
  ]);

  expect(conceptAnchorsForBook([stuck, analogyObs, paperObs], BOOK).map((a) => a.anchor)).toHaveLength(3);
  expect(conceptAnchorsForBook([stuck, analogyObs, paperObs], OTHER_BOOK).map((a) => a.anchor)).toHaveLength(5);

  const { text, shown } = memorySectionWithIds({
    statements: [
      makeStmt({
        id: "s-known-1",
        kind: "known",
        author: "reader",
        text: "Understands physical point invariance under basis change",
        mastery: "reader-recalled-one-relation",
        unverified: "2D matrix change intuition",
        boundary: "Holds for all invertible basis changes A",
      }),
    ],
    anchor: {
      observations: [stuck, analogyObs, unboundedAnalogy, paperObs],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: true,
  });

  expect(text).toContain("mastery: reader-recalled-one-relation");
  expect(text).toContain("boundary: Holds for all invertible basis changes A");
  expect(text).toContain("provisional: reader-recalled-one-relation");
  expect(text).toContain("unverified: Applying on a new 2D non-commuting example");
  expect(text).toContain("Working analogies in this book");
  expect(text).toContain("1D dual-ruler stick stretched 3x | Boundary: A⁻¹TA = T iff AT = TA");
  expect(text).not.toContain("Unbounded analogy");
  expect(text).toContain("Key concept and symbol roles in this book");
  expect(text).toContain("Σ — covariance matrix; role: captures spread to compute U (p.40)");
  expect(text).not.toContain("Long-context decay");
  expect(shown).toEqual(["s-known-1", STUCK_ID, "m-2222222222222222"]);

  // BM25 recall indexes analogy, boundary, unverified, and concept anchors.
  expect(rankObservations([analogyObs, paperObs], "dual-ruler", 5)[0]?.entry.id).toBe("m-2222222222222222");
  expect(rankObservations([analogyObs, paperObs], "eigenvectors", 5)[0]?.entry.id).toBe("m-2222222222222222");
  expect(rankObservations([analogyObs, paperObs], "multi-hop limitation", 5)[0]?.entry.id).toBe("m-4444444444444444");
});

// --- 4. Tool-level & semantic guardrails (observation_update, statement_write, dream) ---

test("observation_update enforces mastery grading, analogy boundaries, concept anchors, and semantic checks", async () => {
  const { fs } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapter = new FileObservationAdapter(store, "topic-1");
  const tools = buildObservationTools(adapter, { bookId: BOOK });
  const write = tools.find((t) => t.name === "observation_update")!;
  const read = tools.find((t) => t.name === "observation_read")!;

  // 1. Rejects closing/recording understood-concept on weak mastery levels or weak prose.
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Understood similarity transform",
      body: "Explained it clearly.",
      mastery: "explained-to-reader",
    }),
  ).rejects.toThrow(/explained-to-reader/);

  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Understood similarity transform",
      body: "Reader said 懂了.",
      mastery: "reader-said-understood",
    }),
  ).rejects.toThrow(/reader-said-understood/);

  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "已掌握相似变换",
      body: "因为读者说了懂了，所以已掌握。",
    }),
  ).rejects.toThrow(/懂了/);

  // 2. Partial mastery requires `unverified`.
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Recalled coordinate invariance",
      body: "Reader explained that point stays fixed.",
      mastery: "reader-recalled-one-relation",
    }),
  ).rejects.toThrow(/unverified/);

  // 3. Analogy without boundary is refused.
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Dual-ruler analogy helped",
      body: "Reader used dual-ruler on a new 1D unit conversion.",
      mastery: "verified-transfer",
      analogy: "1D dual-ruler stick stretched 3x",
    }),
  ).rejects.toThrow(/analogyBoundary/);

  // 4. Over-broad universal generalization without boundary is refused.
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "一维刚好约掉只是特例，高维抵消不了",
      body: "高维永远抵消不了，换基矩阵一定改变。",
      mastery: "verified-transfer",
    }),
  ).rejects.toThrow(/validity boundary/i);

  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "Higher dimensions never cancel in A⁻¹TA",
      body: "Matrices in higher dimensions never cancel.",
      mastery: "verified-transfer",
    }),
  ).rejects.toThrow(/validity boundary/i);

  // 5. Projected variance vs total variance conflation is refused.
  await expect(
    write.execute({
      action: "create",
      type: "understood-concept",
      summary: "总方差在两个主方向的特征值之间做加权平均",
      body: "旋转方向时总方差在10和2之间变化。",
      mastery: "verified-transfer",
    }),
  ).rejects.toThrow(/local\/projected/i);

  // 6. Malformed concept anchor is refused.
  await expect(
    write.execute({
      action: "create",
      type: "belief",
      summary: "Noted paper assumption",
      body: "Author assumes Gaussian noise.",
      conceptAnchors: [{ kind: "paper", aspect: "invalid-aspect", label: "x", detail: "y" }],
    }),
  ).rejects.toThrow(/aspect must be one of/);

  // Nothing invalid reached the store.
  expect(await store.list()).toHaveLength(0);

  // 7. Well-formed bounded observation with provisional mastery + concept anchors succeeds.
  await write.execute({
    action: "create",
    type: "understood-concept",
    summary: "Dual-ruler clarified input/output unit conversion; higher-dim transfer pending",
    body: "Reader explained unit conversion and noted projected variance is distinct from total variance.",
    mastery: "reader-recalled-one-relation",
    unverified: "Applying A⁻¹TA on a new 2D non-commuting example",
    analogy: "1D dual-ruler stick stretched 3x",
    analogyBoundary: "In higher dims A⁻¹TA = T iff AT = TA (e.g. T = 3I still commutes)",
    conceptAnchors: [
      { kind: "math", symbol: "T_A", object: "transformation matrix in basis A", role: "maps new input coords to new output coords", source: "p.34" },
    ],
  });
  const [created] = await store.list();
  expect(created.mastery).toBe("reader-recalled-one-relation");
  expect(created.analogyBoundary).toContain("AT = TA");
  expect(created.conceptAnchors).toHaveLength(1);

  // observation_read prints the structured metadata and concept anchors.
  const full = toolText(await read.execute({ id: created.id }));
  expect(full).toContain("mastery: reader-recalled-one-relation");
  expect(full).toContain("unverified: Applying A⁻¹TA");
  expect(full).toContain("analogy: 1D dual-ruler");
  expect(full).toContain("analogy-boundary: In higher dims");
  expect(full).toContain("Concept anchors:");
  expect(full).toContain("T_A — transformation matrix in basis A");

  // 8. Update also enforces guardrails against merged state.
  await expect(
    write.execute({
      action: "update",
      id: created.id,
      mastery: "reader-said-understood",
    }),
  ).rejects.toThrow(/reader-said-understood/);
});

test("statement_write enforces semantic and mastery guardrails while preserving backward compatibility", async () => {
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

  // Rejects over-broad claim without boundary (exact Astra Max Section II.2 bug).
  await expect(
    tool.execute({
      kind: "known",
      text: "理解了一维刚好约掉只是特例，高维抵消不了",
    }),
  ).rejects.toThrow(/validity boundary/i);

  // Rejects projected vs total variance conflation (exact Astra Max Section II.1 bug).
  await expect(
    tool.execute({
      kind: "known",
      text: "Total variance varies with projection direction between eigenvalues 10 and 2",
    }),
  ).rejects.toThrow(/local\/projected/i);

  // Rejects weak mastery level on known statement.
  await expect(
    tool.execute({
      kind: "known",
      text: "Understands similarity transforms",
      mastery: "reader-said-understood",
    }),
  ).rejects.toThrow(/reader-said-understood/);

  // Accepts bounded statement with provisional mastery & unverified note.
  await tool.execute({
    kind: "known",
    text: "一维双尺子帮助理解换基时输入输出都要换算",
    mastery: "reader-recalled-one-relation",
    unverified: "能否在新的二维例子里解释矩阵为何变化",
    boundary: "高维当且仅当 AT = TA 时 A⁻¹TA = T（如 T = 3I 仍可约掉）",
  });

  const all = await store.listStatements();
  expect(all).toHaveLength(2);
  // Existing persisted statement is untouched.
  expect(all[0]).toEqual(legacyStatement);
  expect(all[1].mastery).toBe("reader-recalled-one-relation");
  expect(all[1].boundary).toContain("AT = TA");
  expect(all[1].established).toBe(localDate(ts));

  const rendered = readerStatementSection(all);
  expect(rendered).toContain("- Prefers plain language before matrices (id s-0000000000000001)");
  expect(rendered).toContain("boundary: 高维当且仅当 AT = TA");
});

test("semantic guardrails allow explicit contrasts and misconception reports", () => {
  expect(
    checkTextSemanticGuardrails(
      "读者曾误把投影方差当作总方差；总方差 Tr(Σ) 在换基时保持不变，不同于单方向投影方差。",
    ),
  ).toEqual([]);
  expect(
    checkTextSemanticGuardrails(
      "1D dual-ruler intuition works for unit conversion; in higher dimensions A⁻¹TA = T iff AT = TA.",
    ),
  ).toEqual([]);
  expect(
    validateObservationWrite({
      type: "stuck-point",
      summary: "Reader wrongly thought total variance varies with projection angle",
      body: "Confused projected variance with total variance.",
    }),
  ).toEqual([]);
  expect(
    validateStatementWrite({
      kind: "known",
      text: "Not familiar with symbolic regression",
    }),
  ).toEqual([]);
});

test("dream proposal validation blocks weak mastery evidence and semantic violations", () => {
  const obsWeak1 = makeObs({
    id: "m-1000000000000001",
    type: "understood-concept",
    mastery: "reader-said-understood",
    created: "2026-12-09",
    updated: "2026-12-09",
  });
  const obsStrong1 = makeObs({
    id: "m-1000000000000002",
    type: "understood-concept",
    mastery: "verified-transfer",
    created: "2026-12-10",
    updated: "2026-12-10",
    analogy: "1D dual-ruler",
    analogyBoundary: "A⁻¹TA = T iff AT = TA",
  });
  const obsStrong2 = makeObs({
    id: "m-1000000000000003",
    type: "understood-concept",
    mastery: "verified-transfer",
    created: "2026-12-12",
    updated: "2026-12-12",
  });

  const candidates = { observations: [obsWeak1, obsStrong1, obsStrong2], statements: [] };
  const materialized = materializeDream(candidates);
  expect(materialized.text).toContain("mastery=reader-said-understood");
  expect(materialized.text).toContain("analogy=1D dual-ruler [boundary: A⁻¹TA = T iff AT = TA]");

  const validated = validateProposals(
    [
      // Dropped: rests on reader-said-understood observation.
      { action: "state", kind: "known", text: "Understands similarity transforms", evidence: [1, 2] },
      // Dropped: over-broad claim without boundary.
      { action: "state", kind: "known", text: "Higher dimensions never cancel in A⁻¹TA", evidence: [2, 3] },
      // Accepted: verified-transfer + bounded claim.
      {
        action: "state",
        kind: "known",
        text: "Understands similarity transforms; knows A⁻¹TA = T iff AT = TA",
        evidence: [2, 3],
      },
    ],
    candidates,
  );
  expect(validated.accepted).toHaveLength(1);
  expect(validated.dropped).toBe(2);
  expect(validated.reasons.some((r) => r.includes("understood-concept"))).toBe(true);
  expect(validated.reasons.some((r) => r.includes("semantic guardrail"))).toBe(true);
});

// --- 5. Prompt alignment checks ---

test("select.ts, distill.ts, retell.ts, and dream prompts align on stuck recovery, mastery rigor, and guardrails", () => {
  const selectSection = observationPromptSection(
    "- [stuck-point] stuck on A⁻¹TA (updated 2026-12-10, id m-1111111111111111)",
    true,
  );
  // Harmonized with context.ts: keep example vs lower dim/analogy vs test hypothesis.
  expect(selectSection).toContain("keep the same example");
  expect(selectSection).toContain("lower the dimensionality");
  expect(selectSection).toContain("test their hypothesis directly");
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
  expect(distillPrompt).toContain("explained-to-reader");
  expect(distillPrompt).toContain("reader-said-understood");
  expect(distillPrompt).toContain("reader-recalled-one-relation");
  expect(distillPrompt).toContain("verified-transfer");
  expect(distillPrompt).toContain("analogyBoundary");
  expect(distillPrompt).toContain("conceptAnchors");
  expect(distillPrompt).toContain("local/projected");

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
  expect(retellPrompt).toContain("analogyBoundary");
  expect(retellPrompt).toContain("local/projected");

  expect(DREAM_SYSTEM_PROMPT).toContain("explained-to-reader");
  expect(DREAM_SYSTEM_PROMPT).toContain("local/projected");
});
