// Field-level set-union merge for statements.json (src/platform/sync/merge/records.ts).
//
// Two devices editing the same statement concurrently — e.g. one appending
// evidence while the other appends a contradiction, or both appending evidence
// offline — union `evidence` and `contradictedBy` deterministically and advance
// `lastSupported` to the later day instead of dropping one side's whole record.
// Run: bun test tests/platform/sync/merge-statements.test.ts

import { expect, test } from "bun:test";
import { mergeFile } from "../../../src/platform/sync/merge";
import type { MergeOutput } from "../../../src/platform/sync/merge/contract";

const enc = new TextEncoder();
const dec = new TextDecoder();
const PATH = "statements.json";

interface StatementRecord {
  id: string;
  kind: string;
  text: string;
  author: string;
  evidence: unknown;
  contradictedBy?: unknown;
  established: string;
  lastSupported: string;
  supersededBy?: string;
  lapsed?: boolean;
}

function makeStmt(overrides: Partial<StatementRecord> = {}): StatementRecord {
  return {
    id: "s-1",
    kind: "known",
    text: "Understands PCA covariance route",
    author: "dream",
    evidence: ["m-base"],
    contradictedBy: [],
    established: "2026-12-01",
    lastSupported: "2026-12-11",
    ...overrides,
  };
}

function doc(...records: StatementRecord[]): Uint8Array {
  return enc.encode(JSON.stringify({ statements: records }, null, 2));
}

function merge(base: Uint8Array | null, local: Uint8Array, remote: Uint8Array): MergeOutput {
  return mergeFile({ path: PATH, base, local, remote });
}

function parsed(out: MergeOutput): StatementRecord[] {
  return (JSON.parse(dec.decode(out.merged)) as { statements: StatementRecord[] }).statements;
}

test("concurrent evidence on one device and contradiction on another both survive", () => {
  const base = doc(makeStmt());
  const devA = doc(
    makeStmt({
      evidence: ["m-base", "m-ev-a"],
      lastSupported: "2026-12-15",
    }),
  );
  const devB = doc(
    makeStmt({
      contradictedBy: ["m-contra-b"],
    }),
  );

  const forward = merge(base, devA, devB);
  const backward = merge(base, devB, devA);

  expect(dec.decode(forward.merged)).toBe(dec.decode(backward.merged));
  expect(forward.contested).toBe(false);
  expect(forward.dropped).toEqual([]);
  expect(forward.copies).toEqual([]);

  const [merged] = parsed(forward);
  expect(merged.evidence).toEqual(["m-base", "m-ev-a"]);
  expect(merged.contradictedBy).toEqual(["m-contra-b"]);
  expect(merged.lastSupported).toBe("2026-12-15");

  // Re-merging the merged output with either side is a no-op (absorption).
  expect(dec.decode(merge(base, forward.merged, devA).merged)).toBe(dec.decode(forward.merged));
  expect(dec.decode(merge(base, forward.merged, devB).merged)).toBe(dec.decode(forward.merged));
});

test("concurrent evidence and contradictions from both sides union, deduplicate, and advance lastSupported", () => {
  const base = doc(makeStmt({ evidence: ["m-1"], contradictedBy: ["m-c0"] }));
  const devA = doc(
    makeStmt({
      evidence: ["m-1", "m-shared", "m-a1", "m-a2"],
      contradictedBy: ["m-c0", "m-ca", "m-cshared"],
      lastSupported: "2026-12-14",
    }),
  );
  const devB = doc(
    makeStmt({
      evidence: ["m-1", "m-b1", "m-shared"],
      contradictedBy: ["m-c0", "m-cshared", "m-cb"],
      lastSupported: "2026-12-16",
    }),
  );

  const forward = merge(base, devA, devB);
  const backward = merge(base, devB, devA);

  expect(dec.decode(forward.merged)).toBe(dec.decode(backward.merged));
  expect(forward.contested).toBe(false);
  expect(forward.dropped).toEqual([]);

  const [merged] = parsed(forward);
  const evidence = merged.evidence as string[];
  const contradictedBy = merged.contradictedBy as string[];

  expect(evidence[0]).toBe("m-1");
  expect(evidence.length).toBe(new Set(evidence).size);
  expect([...evidence].sort()).toEqual(["m-1", "m-a1", "m-a2", "m-b1", "m-shared"]);

  expect(contradictedBy[0]).toBe("m-c0");
  expect(contradictedBy.length).toBe(new Set(contradictedBy).size);
  expect([...contradictedBy].sort()).toEqual(["m-c0", "m-ca", "m-cb", "m-cshared"]);

  expect(merged.lastSupported).toBe("2026-12-16");

  // Absorption holds from both sides.
  expect(dec.decode(merge(base, forward.merged, devA).merged)).toBe(dec.decode(forward.merged));
  expect(dec.decode(merge(base, forward.merged, devB).merged)).toBe(dec.decode(forward.merged));
});

test("evidence addition merges cleanly with supersededBy set on the other device", () => {
  const base = doc(makeStmt());
  const devA = doc(makeStmt({ evidence: ["m-base", "m-new"], lastSupported: "2026-12-15" }));
  const devB = doc(makeStmt({ supersededBy: "s-replacement" }));

  const out = merge(base, devA, devB);
  expect(out.contested).toBe(false);
  expect(out.dropped).toEqual([]);
  const [merged] = parsed(out);
  expect(merged.evidence).toEqual(["m-base", "m-new"]);
  expect(merged.lastSupported).toBe("2026-12-15");
  expect(merged.supersededBy).toBe("s-replacement");
  expect(dec.decode(merge(base, devB, devA).merged)).toBe(dec.decode(out.merged));
});

test("conflicting scalar fields journal only the losing field while still unioning evidence and contradictions", () => {
  const base = doc(makeStmt());
  const devA = doc(
    makeStmt({
      evidence: ["m-base", "m-a"],
      supersededBy: "s-next-a",
    }),
  );
  const devB = doc(
    makeStmt({
      contradictedBy: ["m-contra-b"],
      supersededBy: "s-next-b",
    }),
  );

  const forward = merge(base, devA, devB);
  const backward = merge(base, devB, devA);

  expect(dec.decode(forward.merged)).toBe(dec.decode(backward.merged));
  expect(forward.contested).toBe(true);
  expect(forward.dropped.length).toBe(1);
  expect(forward.dropped[0].id).toBe("s-1.supersededBy");

  const [merged] = parsed(forward);
  expect(merged.evidence).toEqual(["m-base", "m-a"]);
  expect(merged.contradictedBy).toEqual(["m-contra-b"]);
  expect(["s-next-a", "s-next-b"]).toContain(merged.supersededBy as string);
  expect(forward.dropped[0].record).not.toBe(merged.supersededBy);
});

test("with no base, concurrent statements with the same id still union evidence and contradictions", () => {
  const devA = doc(
    makeStmt({ evidence: ["m-a"], contradictedBy: ["m-ca"], lastSupported: "2026-12-10" }),
  );
  const devB = doc(
    makeStmt({ evidence: ["m-b"], contradictedBy: ["m-cb"], lastSupported: "2026-12-12" }),
  );

  const forward = merge(null, devA, devB);
  const backward = merge(null, devB, devA);

  expect(dec.decode(forward.merged)).toBe(dec.decode(backward.merged));
  expect(forward.contested).toBe(false);
  const [merged] = parsed(forward);
  expect([...(merged.evidence as string[])].sort()).toEqual(["m-a", "m-b"]);
  expect([...(merged.contradictedBy as string[])].sort()).toEqual(["m-ca", "m-cb"]);
  expect(merged.lastSupported).toBe("2026-12-12");
});

test("malformed non-string-array evidence falls back safely to atomic record settlement", () => {
  const base = doc(makeStmt());
  const devA = doc(makeStmt({ evidence: "corrupt-not-an-array" }));
  const devB = doc(makeStmt({ evidence: ["m-base", "m-b"] }));

  const forward = merge(base, devA, devB);
  const backward = merge(base, devB, devA);

  expect(dec.decode(forward.merged)).toBe(dec.decode(backward.merged));
  expect(forward.contested).toBe(true);
  expect(forward.dropped.map((d) => d.id)).toEqual(["s-1"]);
});
