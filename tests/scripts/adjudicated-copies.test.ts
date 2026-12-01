// The dry run over copies adjudicated before settlings were recorded
// (scripts/adjudicated-copies): which would qualify, why the others would not,
// and that it changes nothing. Fixtures only.

import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { backfillReport, planBackfill, type BackfillInput } from "../../scripts/adjudicated-copies/plan";
import { readBackfillInput } from "../../scripts/adjudicated-copies/read";
import { resolvedByFor } from "../../src/memory/adjudicate/adjudicate";
import { ADJUDICATE_KIND } from "../../src/memory/adjudicate/sweep";
import { serializeObservation } from "../../src/memory/observations/files";
import { ledgerLineText, type LedgerLine } from "../../src/legion/ledger";
import { contentHash } from "../../src/platform/app/content-hash";
import { conflictCopyPath } from "../../src/platform/sync/merge";
import { encode } from "../../src/platform/sync/merge/text";

const ID = "m-af28d98a8f39e2e7";
const KEPT = `observations/${ID}.md`;
const RUN = `r-${"1".repeat(32)}`;

const obs = (body: string, by?: string) =>
  serializeObservation({
    id: ID,
    type: "belief",
    summary: "S",
    body,
    created: "2026-09-01",
    updated: "2026-09-02",
    anchors: { annotationIds: [], messageIds: [] },
    ...(by ? { extra: [["resolvedBy", by]] as [string, string][] } : {}),
  });

const PARKED = obs("The parked body.");
const COPY = conflictCopyPath(KEPT, encode(PARKED));

const run = (over: Partial<BackfillInput["runs"][number]> = {}) => ({
  id: RUN,
  kind: ADJUDICATE_KIND,
  state: "done" as const,
  brief: COPY,
  output: KEPT,
  briefHash: null,
  ...over,
});

async function input(over: Partial<BackfillInput> = {}): Promise<BackfillInput> {
  return {
    copies: [
      { path: COPY, local: null, base: PARKED, snapshotHash: await contentHash(encode(PARKED)) },
    ],
    runs: [run()],
    kept: new Map([[KEPT, obs("Settled.", resolvedByFor(RUN))]]),
    deletedObservations: new Set(),
    records: [],
    ...over,
  };
}

test("gone here and still remembered by sync: it qualifies", async () => {
  const [row] = await planBackfill(await input());
  expect(row).toEqual({
    copy: COPY,
    kept: KEPT,
    qualifies: true,
    reasons: [],
    runId: RUN,
    hash: await contentHash(encode(PARKED)),
    matched: ["digest", "snapshot"],
    seenIn: ["sync-base", "snapshot"],
  });
});

test("still here, with a ledger line that hashed it: it qualifies on the briefHash too", async () => {
  const hash = await contentHash(encode(PARKED));
  const [row] = await planBackfill(
    await input({
      copies: [{ path: COPY, local: PARKED, base: PARKED, snapshotHash: hash }],
      // Two devices folded the run and only one could still read the copy.
      runs: [run(), run({ briefHash: hash })],
    }),
  );
  expect(row!.qualifies).toBe(true);
  expect(row!.matched).toEqual(["digest", "briefHash", "snapshot"]);
});

test("every other copy is refused with the reason", async () => {
  const refuses = async (over: Partial<BackfillInput>, reason: string) => {
    const [row] = await planBackfill(await input(over));
    expect(row!.qualifies).toBe(false);
    expect(row!.reasons.join(" | ")).toContain(reason);
  };
  const copyWith = (over: Partial<BackfillInput["copies"][number]>) => [
    { path: COPY, local: null, base: PARKED, snapshotHash: null, ...over },
  ];
  const keptWith = (text: string | null) => new Map([[KEPT, text]]);

  await refuses({ copies: [{ path: "settings.conflict-11.json", local: "{}", base: null, snapshotHash: null }] }, "not a conflict copy of a kind");
  await refuses({ runs: [] }, "no finished run is about this copy");
  await refuses({ runs: [run({ kind: "web-research" })] }, "no finished run is about this copy");
  await refuses({ runs: [run({ state: "failed" })] }, "no done run wrote");
  await refuses({ runs: [run({ output: undefined })] }, "no done run wrote");
  await refuses({ runs: [run({ output: "observations/m-0000000000000000.md" })] }, "no done run wrote");
  await refuses({ runs: [run({ brief: `${COPY}x` })] }, "no finished run is about this copy");
  await refuses({ kept: keptWith(null) }, "the kept file is not here");
  await refuses({ kept: keptWith(obs("Never settled.")) }, "carries no resolvedBy");
  await refuses({ kept: keptWith(obs("Settled again.", "legion/r-2")) }, `resolvedBy is legion/r-2, not ${resolvedByFor(RUN)}`);
  await refuses({ deletedObservations: new Set([ID]) }, "has been deleted");
  await refuses({ copies: copyWith({ base: null }) }, "bytes are not here");
  await refuses({ copies: copyWith({ base: `${PARKED}more` }) }, "do not match the digest");
  await refuses({ copies: copyWith({ local: PARKED, base: `${PARKED}more` }) }, "not what sync last agreed");
  await refuses({ runs: [run({ briefHash: "0".repeat(32) })] }, "do not match the briefHash");
  await refuses({ copies: copyWith({ snapshotHash: "0".repeat(32) }) }, "sync last saw other bytes");
  await refuses(
    {
      records: [
        {
          copy: COPY,
          hash: await contentHash(encode(PARKED)),
          into: { hash: "0".repeat(32) },
          after: { hash: "0".repeat(32), marks: [] },
          at: "",
        },
      ],
    },
    "already recorded",
  );
});

test("a whole-file kind is never vouched for by a mark it cannot carry", async () => {
  const path = "prep-deadbeef/paper.md";
  const copy = conflictCopyPath(path, encode("parked\n"));
  const [row] = await planBackfill({
    copies: [{ path: copy, local: "parked\n", base: null, snapshotHash: null }],
    runs: [run({ brief: copy, output: path })],
    kept: new Map([[path, "kept\n"]]),
    deletedObservations: new Set(),
    records: [],
  });
  expect(row!.reasons).toEqual(["the kept file's kind carries no resolvedBy"]);
});

// The whole tree: path, bytes and mtime.
function tree(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) return [`${rel}/`, ...tree(root, rel)];
    return [`${rel} ${statSync(join(root, rel)).mtimeMs} ${readFileSync(join(root, rel), "base64")}`];
  });
}

test("read off a directory: the same answer, and the directory is as it was", async () => {
  const root = mkdtempSync(join(tmpdir(), "adjudicated-copies-"));
  try {
    const put = (path: string, text: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    const line: LedgerLine = {
      ...run(),
      delegator: "program:prose-conflict-sweep",
      attempts: 1,
      createdAt: 1,
      endedAt: 2,
      deliveredAt: 3,
      briefHash: null,
    };
    put("legion/ledger/2026-09-26.jsonl", `${ledgerLineText(line)}\nnot json\n`);
    put(KEPT, obs("Settled.", resolvedByFor(RUN)));
    put(`sync-base/${COPY}`, PARKED);
    put("sync-state.json", JSON.stringify({ snapshot: { [COPY]: { rev: 1, hash: await contentHash(encode(PARKED)) } } }));
    // A copy still here that nothing settled, one a hot run failed on, and a
    // brief that is not a path in here at all.
    const open = conflictCopyPath(KEPT, encode(obs("Open.")));
    put(open, obs("Open."));
    const failed = conflictCopyPath(KEPT, encode(obs("Failed.")));
    put(failed, obs("Failed."));
    put("legion/runs/r-2.json", JSON.stringify({ id: "r-2", kind: ADJUDICATE_KIND, state: "failed", brief: failed }));
    put("legion/runs/r-3.json", JSON.stringify({ id: "r-3", kind: ADJUDICATE_KIND, state: "done", brief: "../../outside.conflict-1.md" }));

    const before = tree(root);
    const rows = await planBackfill(readBackfillInput(root));
    expect(rows.filter((r) => r.qualifies).map((r) => r.copy)).toEqual([COPY]);
    expect(rows.map((r) => r.copy).sort()).toEqual([COPY, open, failed].sort());
    const report = backfillReport(rows);
    expect(report).toContain("Would qualify: 1");
    expect(report).toContain(`no done run wrote ${KEPT} (r-2 failed, output none)`);

    const child = Bun.spawnSync(["bun", "scripts/adjudicated-copies.ts", root], {
      cwd: join(import.meta.dir, "../.."),
    });
    expect(child.exitCode).toBe(0);
    expect(child.stdout.toString().trim()).toBe(report);
    expect(tree(root)).toEqual(before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("nothing in it can write: two reading calls are all it takes from the filesystem", () => {
  const dir = join(import.meta.dir, "../../scripts");
  for (const file of ["adjudicated-copies.ts", "adjudicated-copies/plan.ts", "adjudicated-copies/read.ts"]) {
    const code = readFileSync(join(dir, file), "utf8");
    const fsImports = [...code.matchAll(/import \{([^}]*)\} from "node:fs[^"]*"/g)].flatMap((m) =>
      m[1]!.split(",").map((s) => s.trim()),
    );
    expect(fsImports.filter((name) => !["readFileSync", "readdirSync"].includes(name))).toEqual([]);
    expect(code).not.toMatch(/Bun\.(write|file|spawn)|appData|recordSettledCopy|settledCopyLine|fetch\(|child_process|\.remove\(|\.write\(/);
  }
});
