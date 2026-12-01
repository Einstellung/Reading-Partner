// Recording the settling of copies adjudicated before settlings were recorded
// (scripts/adjudicated-copies-record.ts): what it refuses, and that the deletion
// log is the only thing it ever changes. Fixtures only.

import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { UNKNOWN_AFTER, backfillRecord } from "../../scripts/adjudicated-copies/record";
import { appendRecords, planLines, Refused } from "../../scripts/adjudicated-copies/write";
import { ledgerLineText, type LedgerLine } from "../../src/legion/ledger";
import { resolvedByFor } from "../../src/memory/adjudicate/adjudicate";
import { ADJUDICATE_KIND } from "../../src/memory/adjudicate/sweep";
import { serializeObservation } from "../../src/memory/observations/files";
import { contentHash } from "../../src/platform/app/content-hash";
import { DELETED_BOOKS_FILE, effectiveDeletions } from "../../src/platform/app/deleted-books";
import {
  isSettledInto,
  parseSettledCopies,
  settledCopyLine,
  type SettledCopy,
} from "../../src/platform/app/settled-copies";
import { conflictCopyPath } from "../../src/platform/sync/merge";
import { encode } from "../../src/platform/sync/merge/text";
import { inSyncRange } from "../../src/platform/sync/syncFs";

const ENDED = Date.parse("2026-09-26T08:00:00.000Z");
const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const NAMED = "m-d3416aa9710ddc16";
const MOVED = "m-af28d98a8f39e2e7";
// Not valid JSON, not ended by a newline, and not only ASCII: kept as it is.
const LOG = `{"bookId":"aa","at":"2026-09-01"}\r\n\nnot json, 不是\n{"kind":"topic","id":"t","op":"delete","at":"2026-10-01"}`;

const keptOf = (id: string) => `observations/${id}.md`;
const runOf = (id: string) => `r-${id.slice(2).repeat(2)}`;
const hashOf = (text: string) => contentHash(encode(text));

const obs = (id: string, body: string, by?: string) =>
  serializeObservation({
    id,
    type: "belief",
    summary: "S",
    body,
    created: "2026-09-01",
    updated: "2026-09-02",
    anchors: { annotationIds: [], messageIds: [] },
    ...(by ? { extra: [["resolvedBy", by]] as [string, string][] } : {}),
  });

const PARKED: Record<string, string> = { [NAMED]: obs(NAMED, "Parked."), [MOVED]: obs(MOVED, "Parked, with its id widened.") };
const COPY: Record<string, string> = {
  // Its name is of its bytes.
  [NAMED]: conflictCopyPath(keptOf(NAMED), encode(PARKED[NAMED]!)),
  // Its name is of the bytes it had before something rewrote it.
  [MOVED]: conflictCopyPath(keptOf(MOVED), encode(obs("m-af28d98a", "Parked, with its id widened."))),
};
const named = COPY[NAMED]!;
const moved = COPY[MOVED]!;

let dir: string;
let root: string;
let backups: string;

const put = (path: string, text: string | Uint8Array) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path: string) => readFileSync(join(root, path), "utf8");
const logText = () => read(DELETED_BOOKS_FILE);

async function ledger(id: string, over: Partial<LedgerLine> = {}): Promise<string> {
  return ledgerLineText({
    id: runOf(id),
    kind: ADJUDICATE_KIND,
    state: "done",
    brief: COPY[id]!,
    output: keptOf(id),
    delegator: "program:prose-conflict-sweep",
    attempts: 1,
    createdAt: ENDED - 1000,
    endedAt: ENDED,
    deliveredAt: ENDED + 1000,
    briefHash: await hashOf(PARKED[id]!),
    ...over,
  });
}

async function putLedger(over: Partial<LedgerLine> = {}): Promise<void> {
  put("legion/ledger/2026-09-26.jsonl", `${await ledger(NAMED, over)}\n${await ledger(MOVED, over)}\n`);
}

async function putSnapshot(over: Record<string, string> = {}): Promise<void> {
  const snapshot: Record<string, unknown> = {};
  for (const id of [NAMED, MOVED]) snapshot[COPY[id]!] = { rev: 1, hash: await hashOf(PARKED[id]!) };
  for (const [path, hash] of Object.entries(over)) snapshot[path] = { rev: 1, hash };
  put("sync-state.json", JSON.stringify({ snapshot }));
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "adjudicated-copies-record-"));
  root = join(dir, "data");
  backups = join(dir, "backups");
  mkdirSync(root);
  mkdirSync(backups);
  for (const id of [NAMED, MOVED]) {
    put(keptOf(id), obs(id, "Settled.", resolvedByFor(runOf(id))));
    put(`sync-base/${COPY[id]}`, PARKED[id]!);
  }
  await putLedger();
  await putSnapshot();
  put(DELETED_BOOKS_FILE, LOG);
  put("settings.json", "{}");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

// Every path, with its bytes, its mode and when it was written.
function tree(at: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (rel: string) => {
    for (const e of readdirSync(join(at, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.set(`${path}/`, "");
        walk(path);
      } else {
        const st = statSync(join(at, path));
        out.set(path, `${st.mode} ${st.ino} ${st.mtimeMs} ${readFileSync(join(at, path), "base64")}`);
      }
    }
  };
  walk("");
  return out;
}

const both = { copies: [named, moved], acceptDigestMismatch: [moved] };
const only = (copy: string, ...accept: string[]) => ({ copies: [copy], acceptDigestMismatch: accept });
const append = (request = both, beforeRename?: () => void) =>
  appendRecords(root, request, {
    backup: join(backups, "log.bak"),
    now: NOW,
    ...(beforeRename ? { beforeRename } : {}),
  });

// Refused both dry and for real, for a reason, with nothing changed anywhere.
async function refuses(request: typeof both, reason: string): Promise<void> {
  const before = tree(dir);
  for (const attempt of [() => planLines(root, request), () => append(request)]) {
    let error: unknown = null;
    try {
      await attempt();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Refused);
    expect((error as Refused).message).toContain(reason);
    expect(tree(dir)).toEqual(before);
  }
}

test("the lines, and nothing else, and only with the waiver for the copy that needs it", async () => {
  const before = tree(dir);
  const lines = await planLines(root, both);
  expect(tree(dir)).toEqual(before);
  expect(lines.map((line) => JSON.parse(line))).toEqual(
    await Promise.all(
      [NAMED, MOVED].map(async (id) => ({
        kind: "conflict-copy",
        id: COPY[id],
        op: "delete",
        at: "2026-09-26T08:00:00.000Z",
        hash: await hashOf(PARKED[id]!),
        into: { hash: await hashOf(read(keptOf(id))), mark: `resolvedBy: ${resolvedByFor(runOf(id))}` },
        after: { hash: "0".repeat(32), marks: [] },
      })),
    ),
  );
});

test("written: the log gains the lines at its end, the backup is the log, no other byte moves", async () => {
  chmodSync(join(root, DELETED_BOOKS_FILE), 0o640);
  const before = tree(dir);
  const lines = await planLines(root, both);
  const out = await append();
  expect(out.lines).toEqual(lines);
  expect(logText()).toBe(`${LOG}\n${lines.join("\n")}\n`);
  expect(statSync(join(root, DELETED_BOOKS_FILE)).mode & 0o777).toBe(0o640);
  expect(out.backup.startsWith(backups)).toBe(true);
  expect(out.backup).toContain("log.bak.2026-11-30T20-00-00-000Z");
  expect(readFileSync(out.backup, "utf8")).toBe(LOG);

  const after = tree(dir);
  const log = `data/${DELETED_BOOKS_FILE}`;
  const backup = out.backup.slice(dir.length + 1);
  expect([...after.keys()].sort()).toEqual([...before.keys(), backup].sort());
  for (const [path, was] of before) if (path !== log) expect(after.get(path)).toBe(was);

  // What was in the log still says what it said, and the new lines are read.
  expect(effectiveDeletions(logText())).toEqual(effectiveDeletions(LOG));
  expect(parseSettledCopies(logText()).map((r) => r.copy)).toEqual([named, moved]);
});

test("a log that ends in a newline gains no blank line; an empty one is written from its start", async () => {
  for (const log of [`${LOG}\n`, ""]) {
    put(DELETED_BOOKS_FILE, log);
    const { lines, backup } = await append();
    expect(logText()).toBe(`${log}${lines.join("\n")}\n`);
    unlinkSync(backup);
  }
});

test("twice is refused, and so is a run that names one already recorded beside one that is not", async () => {
  await append(only(named));
  const once = logText();
  await refuses(only(named), "already recorded");
  await refuses(both, "already recorded");
  expect(logText()).toBe(once);
  await appendRecords(root, only(moved, moved), { backup: join(backups, "second"), now: NOW });
  expect(parseSettledCopies(logText()).map((r) => r.copy)).toEqual([named, moved]);
});

test("the waiver: one condition, one path, and only where the run's briefHash stands in", async () => {
  await refuses(only(moved), "do not match the digest in the name");
  await refuses({ copies: [named, moved], acceptDigestMismatch: [] }, "do not match the digest in the name");
  // Another path's waiver is not this one's.
  await refuses({ copies: [named, moved], acceptDigestMismatch: [named] }, `${moved}: the bytes do not match the digest`);
  await refuses(only(named, moved), "not one of the named copies");
  await refuses(only(named, named), "nothing to accept");

  // No briefHash, the wrong one, or one that only another run has.
  await putLedger({ briefHash: null });
  await refuses(only(moved, moved), "no briefHash of its run stands in for it");
  await putLedger({ briefHash: "1".repeat(32) });
  await refuses(only(moved, moved), "do not match the briefHash in the ledger");
  await putLedger({ briefHash: null });
  appendFileSync(join(root, "legion/ledger/2026-09-26.jsonl"), `${await ledger(MOVED, { id: "r-other" })}\n`);
  await refuses(only(moved, moved), "no briefHash of its run stands in for it");
});

test("every other condition holds with the waiver as without it", async () => {
  const cases: [string, () => void | Promise<void>][] = [
    ["no finished run is about this copy", () => put("legion/ledger/2026-09-26.jsonl", "")],
    ["no done run wrote", () => putLedger({ state: "failed" })],
    ["the kept file is not here", () => unlinkSync(join(root, keptOf(MOVED)))],
    ["carries no resolvedBy", () => put(keptOf(MOVED), obs(MOVED, "Unmarked."))],
    ["the kept file's resolvedBy is legion/r-2", () => put(keptOf(MOVED), obs(MOVED, "Again.", "legion/r-2"))],
    ["has been deleted", () => put("observations/deleted-observations.jsonl", `{"id":"${MOVED}","at":"2026-10-01"}\n`)],
    ["sync last saw other bytes", () => putSnapshot({ [moved]: "2".repeat(32) })],
    ["not what sync last agreed", () => put(moved, `${PARKED[MOVED]}more`)],
    ["do not match the briefHash", () => put(`sync-base/${moved}`, `${PARKED[MOVED]}more`)],
    ["bytes are not here", () => unlinkSync(join(root, `sync-base/${moved}`))],
  ];
  const snapshotOfFixture = async () => {
    for (const path of [moved, "observations/deleted-observations.jsonl"]) rmSync(join(root, path), { force: true });
    put(keptOf(MOVED), obs(MOVED, "Settled.", resolvedByFor(runOf(MOVED))));
    put(`sync-base/${moved}`, PARKED[MOVED]!);
    await putLedger();
    await putSnapshot();
  };
  for (const [reason, spoil] of cases) {
    await spoil();
    await refuses(only(moved, moved), reason);
    // One that fails takes the one that does not with it.
    await refuses(both, reason);
    await snapshotOfFixture();
  }
  expect(await planLines(root, both)).toHaveLength(2);
});

test("a name that is not one: nothing named, named twice, unknown, all, outside", async () => {
  await refuses({ copies: [], acceptDigestMismatch: [] }, "no copy is named");
  await refuses({ copies: [named, named], acceptDigestMismatch: [] }, "named twice");
  await refuses(only("observations/m-0000000000000000.conflict-00000000.md"), "not a copy this directory knows of");
  await refuses(only("all"), "not a copy this directory knows of");
  await refuses(only(`./${named}`), "not a copy this directory knows of");
  await refuses(only("../data/x.conflict-1.md"), "not a path inside");
});

test("what is there and will not read is not what is not there", async () => {
  const bad = new Uint8Array([0xff, 0xfe, 0x00]);
  const fails = async (path: string, reason: string) => {
    let was: Buffer | null = null;
    try {
      was = readFileSync(join(root, path));
    } catch {}
    put(path, bad);
    await refuses(both, reason);
    if (was) put(path, was);
    else unlinkSync(join(root, path));
  };
  await fails(DELETED_BOOKS_FILE, "does not read");
  await fails("sync-state.json", "does not read");
  await fails("observations/deleted-observations.jsonl", "does not read");
  await fails(named, "does not read");
  await fails(`sync-base/${moved}`, "does not read");
  put("sync-state.json", "{");
  await refuses(both, "does not parse");
  await putSnapshot();

  unlinkSync(join(root, DELETED_BOOKS_FILE));
  await refuses(both, "is not there");
  put("elsewhere", LOG);
  symlinkSync(join(root, "elsewhere"), join(root, DELETED_BOOKS_FILE));
  await refuses(both, "is not a regular file");
});

test("a log, a kept file or a ledger that changes before the rename stops it", async () => {
  const changes: [string, string, string][] = [
    [DELETED_BOOKS_FILE, '\n{"bookId":"bb","at":"2026-11-30"}\n', "the deletion log changed"],
    [keptOf(NAMED), "\nEdited meanwhile.\n", "changed while they were being written"],
    [`sync-base/${named}`, "more", "do not match the digest"],
  ];
  for (const [path, text, reason] of changes) {
    const was = readFileSync(join(root, path));
    const names = [...tree(root).keys()];
    let error: unknown = null;
    try {
      await append(both, () => appendFileSync(join(root, path), text));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Refused);
    expect((error as Refused).message).toContain(reason);
    // The change that was made is there; nothing of ours is.
    expect([...tree(root).keys()]).toEqual(names);
    expect(read(path)).toBe(was.toString("utf8") + text);
    expect(parseSettledCopies(logText())).toEqual([]);
    for (const name of readdirSync(backups)) unlinkSync(join(backups, name));
    put(path, was);
  }
});

test("the backup: outside the directory however it is spelled, and never over another", async () => {
  const at = (backup: string) => appendRecords(root, both, { backup, now: NOW });
  symlinkSync(root, join(dir, "way-in"));
  for (const path of [join(root, "log.bak"), join(root, "observations/log.bak"), join(dir, "way-in/log.bak")]) {
    const before = tree(root);
    await expect(at(path)).rejects.toThrow("outside the AppData directory");
    expect(tree(root)).toEqual(before);
  }
  await expect(at(join(dir, "nowhere/log.bak"))).rejects.toThrow("is not there");
  writeFileSync(join(backups, "log.bak.2026-11-30T20-00-00-000Z"), "somebody's");
  await expect(at(join(backups, "log.bak"))).rejects.toThrow("EEXIST");
  expect(readFileSync(join(backups, "log.bak.2026-11-30T20-00-00-000Z"), "utf8")).toBe("somebody's");
  expect(logText()).toBe(LOG);
  // A sibling whose name begins with the directory's is not in it.
  mkdirSync(`${root}-backups`);
  await at(join(`${root}-backups`, "log.bak"));
  expect(parseSettledCopies(logText())).toHaveLength(2);
});

test("a temp file that is left behind by a kill is not one sync carries", () => {
  expect(inSyncRange(`.${DELETED_BOOKS_FILE}.1.2.tmp`)).toBe(false);
});

test("the command: dry by default, --write only with --backup, and the same lines either way", async () => {
  const run = (...args: string[]) => {
    const child = Bun.spawnSync(["bun", "scripts/adjudicated-copies-record.ts", ...args], {
      cwd: join(import.meta.dir, "../.."),
    });
    return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
  };
  const args = [root, "--copy", named, "--copy", moved, "--accept-digest-mismatch", moved];
  const before = tree(dir);
  const bak = join(backups, "log.bak");
  for (const bad of [
    [],
    [root],
    [root, "--all"],
    [root, "--copy"],
    [root, named],
    [...args, "--write"],
    [...args, "--backup", bak],
    [...args, "--write", "--backup", bak, "--backup", bak],
  ]) {
    expect(run(...bad).code).toBe(2);
  }
  expect(run(root, "--copy", moved)).toMatchObject({ code: 1, out: "" });
  const dry = run(...args);
  expect(dry.code).toBe(0);
  expect(dry.out.trim().split("\n")).toEqual(await planLines(root, both));
  expect(tree(dir)).toEqual(before);

  const wrote = run(...args, "--write", "--backup", bak);
  expect(wrote).toMatchObject({ code: 0, out: dry.out });
  expect(logText()).toBe(`${LOG}\n${dry.out}`);
  expect(readdirSync(backups)).toHaveLength(1);
  expect(run(...args, "--write", "--backup", bak).code).toBe(1);
});

// --- what a record grants ------------------------------------------------------------

test("a backfilled record recognises the kept file for its own copy and vouches for no other", async () => {
  const kept = read(keptOf(MOVED));
  const hash = await hashOf(PARKED[MOVED]!);
  const mine = await backfillRecord({ copy: moved, hash, kept, resolvedBy: resolvedByFor(runOf(MOVED)), settledAt: ENDED });
  const keptHash = await hashOf(kept);
  const edited = kept.replace("Settled.", "Settled, and edited.");
  const now = [
    { hash: keptHash, text: kept },
    { hash: await hashOf(edited), text: edited },
  ];
  for (const file of now) {
    expect(isSettledInto([mine], moved, hash, file)).toBe(true);
    expect(isSettledInto([mine], moved, "3".repeat(32), file)).toBe(false);
    expect(isSettledInto([mine], named, hash, file)).toBe(false);
  }
  const bare = obs(MOVED, "Settled.");
  expect(isSettledInto([mine], moved, hash, { hash: await hashOf(bare), text: bare })).toBe(false);

  // Another record of the same file, wherever its settling ended: whatever it
  // can reach with this one in the log it could reach without it.
  const sibling = conflictCopyPath(keptOf(MOVED), encode("another"));
  const other = (into: SettledCopy["into"], after = mine.after): SettledCopy => ({
    copy: sibling,
    hash: "4".repeat(32),
    into,
    after,
    at: "",
  });
  const intos: SettledCopy["into"][] = [
    { hash: "5".repeat(32) },
    { hash: "5".repeat(32), mark: "resolvedBy: legion/r-earlier" },
    { hash, mark: "resolvedBy: legion/r-earlier" },
    { hash: keptHash, mark: "resolvedBy: legion/r-earlier" },
    { hash: await hashOf(edited) },
    { ...mine.into },
  ];
  for (const s of intos.map((into) => other(into))) {
    for (const file of now) {
      expect(isSettledInto([s, mine], sibling, s.hash, file)).toBe(isSettledInto([s], sibling, s.hash, file));
    }
  }
  // Two of them vouch for nothing of each other's either.
  const twin = { ...mine, copy: sibling, hash: "6".repeat(32), into: { hash: "7".repeat(32), mark: "resolvedBy: legion/r-x" } };
  for (const file of now) expect(isSettledInto([twin, mine], sibling, twin.hash, file)).toBe(false);

  // Which is not so of an `after` that names a file: the parked bytes would do.
  const wrong = { ...mine, after: { hash, marks: [] } };
  const s = other(intos[2]!);
  expect(isSettledInto([s], sibling, s.hash, now[1]!)).toBe(false);
  expect(isSettledInto([s, wrong], sibling, s.hash, now[1]!)).toBe(true);
  expect(UNKNOWN_AFTER).toEqual({ hash: "0".repeat(32), marks: [] });
});

test("a line of the log that a new record would lend its file to is a refusal", async () => {
  // Only a record whose own file is the one no file is could be reached.
  const s: SettledCopy = {
    copy: conflictCopyPath(keptOf(MOVED), encode("another")),
    hash: "4".repeat(32),
    into: { hash: "0".repeat(32) },
    after: { hash: "8".repeat(32), marks: [] },
    at: "",
  };
  put(DELETED_BOOKS_FILE, `${settledCopyLine(s)}\n`);
  await refuses(both, "would change what is already recorded");
});
