// What the plan needs, read out of an AppData directory. The only filesystem
// calls here are the two that read, and a path out of a file that would leave
// the directory is not one it reads.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseTombstones } from "../../src/memory/observations/files";
import { ADJUDICATE_KIND } from "../../src/memory/adjudicate/sweep";
import { parseConflictPath } from "../../src/memory/adjudicate/conflicts";
import { parseLedgerLine } from "../../src/legion/ledger";
import { DELETED_BOOKS_FILE } from "../../src/platform/app/deleted-books";
import { parseSettledCopies } from "../../src/platform/app/settled-copies";
import type { BackfillInput, CopyOnDisk, FinishedRun } from "./plan";

const COPY = /\.conflict-[0-9a-f]+\.md$/;

function names(root: string, dir: string, kind: "file" | "dir"): string[] {
  try {
    return readdirSync(join(root, dir), { withFileTypes: true })
      .filter((e) => (kind === "file" ? e.isFile() : e.isDirectory()))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function text(root: string, path: string): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(join(root, path)));
  } catch {
    return null;
  }
}

function json(root: string, path: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text(root, path) ?? "");
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// Every directory an adjudicated kind is parked in, under AppData or under its
// mirror in sync-base/.
function copyPaths(root: string, under: string): string[] {
  const at = (dir: string) => [under, dir].filter((p) => p !== "").join("/");
  const prep = names(root, under, "dir").filter((name) => name.startsWith("prep-"));
  const out: string[] = [];
  for (const dir of ["", "observations", ...prep.flatMap((p) => [p, `${p}/chapters`])]) {
    for (const name of names(root, at(dir), "file")) {
      if (COPY.test(name)) out.push(dir === "" ? name : `${dir}/${name}`);
    }
  }
  return out;
}

function finishedRuns(root: string): FinishedRun[] {
  const out: FinishedRun[] = [];
  for (const name of names(root, "legion/ledger", "file")) {
    if (!name.endsWith(".jsonl")) continue;
    for (const raw of (text(root, `legion/ledger/${name}`) ?? "").split("\n")) {
      const line = raw.trim() === "" ? null : parseLedgerLine(raw);
      if (line?.kind === ADJUDICATE_KIND) out.push(line);
    }
  }
  for (const name of names(root, "legion/runs", "file")) {
    const run = json(root, `legion/runs/${name}`);
    if (run?.kind !== ADJUDICATE_KIND) continue;
    const { id, state, brief, output, endedAt } = run;
    if (typeof id !== "string" || typeof brief !== "string") continue;
    if (state !== "done" && state !== "failed" && state !== "cancelled") continue;
    out.push({
      id,
      kind: ADJUDICATE_KIND,
      state,
      brief,
      ...(typeof output === "string" ? { output } : {}),
      ...(typeof endedAt === "number" ? { endedAt } : {}),
    });
  }
  return out;
}

/** Everything the plan is made from, out of the AppData directory at `root`. */
export function readBackfillInput(root: string): BackfillInput {
  const runs = finishedRuns(root);
  const snapshot = (json(root, "sync-state.json")?.snapshot ?? {}) as Record<string, { hash?: unknown }>;
  const named = [...Object.keys(snapshot), ...runs.map((r) => r.brief)].filter(
    (p) => COPY.test(p) && !p.startsWith("/") && !p.split("/").includes(".."),
  );
  const paths = new Set<string>([...copyPaths(root, ""), ...copyPaths(root, "sync-base"), ...named]);
  const copies: CopyOnDisk[] = [...paths].map((path) => {
    const hash = snapshot[path]?.hash;
    return {
      path,
      local: text(root, path),
      base: text(root, `sync-base/${path}`),
      snapshotHash: typeof hash === "string" ? hash : null,
    };
  });
  const kept = new Map<string, string | null>();
  for (const path of paths) {
    const conflict = parseConflictPath(path);
    if (conflict) kept.set(conflict.path, text(root, conflict.path));
  }
  return {
    copies,
    runs,
    kept,
    deletedObservations: parseTombstones(text(root, "observations/deleted-observations.jsonl") ?? ""),
    records: parseSettledCopies(text(root, DELETED_BOOKS_FILE) ?? ""),
  };
}
