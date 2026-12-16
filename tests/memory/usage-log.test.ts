// The memory usage log (src/memory/usage/log.ts): local-only, bounded
// diagnostic log, one file per device. Run: bun test.

import { expect, test } from "bun:test";
import { inSyncRange } from "../../src/platform/sync/syncFs";
import {
  appendLines,
  capUsageLog,
  createUsageLog,
  usageLogFile,
  type UsageEntry,
  type UsageLogOptions,
} from "../../src/memory/usage/log";

const JULY_17 = new Date("2026-07-17T12:00:00Z").getTime();
const UTF8 = new TextEncoder();

function makeLog(deviceId = "device1", options?: UsageLogOptions, now = () => JULY_17) {
  const files = new Map<string, string>();
  const log = createUsageLog(
    {
      async read(path) {
        return files.get(path) ?? null;
      },
      async write(path, content) {
        files.set(path, content);
      },
      deviceId: () => deviceId,
      now,
    },
    options,
  );
  return { log, files };
}

function makeAppendLog(deviceId = "device1", options?: UsageLogOptions, now = () => JULY_17) {
  const files = new Map<string, string>();
  let reads = 0;
  let writes = 0;
  let appends = 0;
  let stats = 0;
  const log = createUsageLog(
    {
      async read(path) {
        reads += 1;
        return files.get(path) ?? null;
      },
      async write(path, content) {
        writes += 1;
        files.set(path, content);
      },
      async append(path, content) {
        appends += 1;
        files.set(path, (files.get(path) ?? "") + content);
      },
      async stat(path) {
        stats += 1;
        const text = files.get(path);
        return text === undefined ? null : { size: UTF8.encode(text).length };
      },
      deviceId: () => deviceId,
      now,
    },
    options,
  );
  return {
    log,
    files,
    counts: () => ({ reads, writes, appends, stats }),
  };
}

function lines(text: string): UsageEntry[] {
  return text
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as UsageEntry);
}

test("a batch is one write, and the file keeps everything already in it", async () => {
  const { log, files } = makeLog();
  const path = usageLogFile("device1");

  await log.logUsage([
    { kind: "shown", id: "s-0123456789abcdef" },
    { kind: "cited", id: "m-0123456789abcdef", query: "bm25" },
  ]);
  await log.logUsage([{ kind: "rejected", id: "s-0123456789abcdef" }]);

  expect(lines(files.get(path) as string)).toEqual([
    { at: "2026-07-17T12:00:00.000Z", device: "device1", kind: "shown", id: "s-0123456789abcdef" },
    {
      at: "2026-07-17T12:00:00.000Z",
      device: "device1",
      kind: "cited",
      id: "m-0123456789abcdef",
      query: "bm25",
    },
    { at: "2026-07-17T12:00:00.000Z", device: "device1", kind: "rejected", id: "s-0123456789abcdef" },
  ]);
  expect((files.get(path) as string).endsWith("\n")).toBe(true);
});

test("nothing to log writes nothing at all", async () => {
  const { log, files } = makeLog();
  await log.logUsage([]);
  expect(files.size).toBe(0);
});

// The identity is minted at startup. A call before that would write
// "memory-usage-.jsonl", which should be dropped.
test("a device with no identity yet writes nothing", async () => {
  const { log, files } = makeLog("");
  await log.logUsage([{ kind: "shown", id: "s-0123456789abcdef" }]);
  expect(files.size).toBe(0);
  expect(inSyncRange(usageLogFile(""))).toBe(false);
});

test("memory usage logs stay local and out of sync range", () => {
  expect(usageLogFile("device1")).toBe("memory-usage-device1.jsonl");
  expect(inSyncRange("memory-usage-device1.jsonl")).toBe(false);
  expect(inSyncRange("memory-usage-4d9f1b0a.jsonl")).toBe(false);
});

// A half-written line is one line a reader skips, not a reason to rewrite the
// file: appendLines leaves existing bytes untouched and adds a newline if needed.
test("bad bytes already in the file are left exactly where they are", () => {
  const broken = '{"at":"2026-07-17T12:00:00.000Z","dev';
  const out = appendLines(broken, [
    { at: "2026-07-17T12:00:00.000Z", device: "device1", kind: "shown", id: "s-1" },
  ]);
  expect(out.startsWith(`${broken}\n`)).toBe(true);
  // Two lines: the corrupt one, untouched, and the new one after it.
  expect(out.split("\n").filter((l) => l.trim() !== "").length).toBe(2);
});

// Callers log without awaiting, so two of them overlap. Without one writer at a
// time both read the same prior content and the second write drops the first
// batch (pitfall 338).
test("batches logged at the same moment all land, in the order they were logged", async () => {
  const files = new Map<string, string>();
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const log = createUsageLog({
    async read(path) {
      await tick();
      return files.get(path) ?? null;
    },
    async write(path, content) {
      await tick();
      files.set(path, content);
    },
    deviceId: () => "device1",
    now: () => JULY_17,
  });

  const ids = Array.from({ length: 8 }, (_, i) => `s-${i}`);
  await Promise.all(ids.map((id) => log.logUsage([{ kind: "shown", id }])));

  expect(lines(files.get(usageLogFile("device1")) as string).map((e) => e.id)).toEqual(ids);
});

test("intra-batch duplicate entries are deduplicated while preserving order", async () => {
  const { log, files } = makeLog();
  await log.logUsage([
    { kind: "shown", id: "s-1" },
    { kind: "shown", id: "s-2" },
    { kind: "shown", id: "s-1" },
    { kind: "cited", id: "s-1" },
    { kind: "cited", id: "s-1", query: "pca" },
    { kind: "cited", id: "s-1", query: "pca" },
  ]);

  const got = lines(files.get(usageLogFile("device1")) as string);
  expect(got.map((e) => `${e.kind}:${e.id}:${e.query ?? ""}`)).toEqual([
    "shown:s-1:",
    "shown:s-2:",
    "cited:s-1:",
    "cited:s-1:pca",
  ]);
});

test("identical shown dumps repeated within the burst window are suppressed", async () => {
  let clock = JULY_17;
  const { log, files, counts } = makeAppendLog(
    "device1",
    { shownDedupeWindowMs: 60_000 },
    () => clock,
  );
  const path = usageLogFile("device1");

  await log.logUsage([
    { kind: "shown", id: "s-1" },
    { kind: "shown", id: "s-2" },
  ]);
  expect(counts().appends).toBe(1);

  // 15s later: identical set (even in a different order) -> zero I/O.
  clock += 15_000;
  await log.logUsage([
    { kind: "shown", id: "s-2" },
    { kind: "shown", id: "s-1" },
  ]);
  expect(counts().appends).toBe(1);

  // 30s later: still inside window -> zero I/O.
  clock += 15_000;
  await log.logUsage([
    { kind: "shown", id: "s-1" },
    { kind: "shown", id: "s-2" },
  ]);
  expect(counts().appends).toBe(1);

  // Non-shown events are never suppressed even inside the window.
  await log.logUsage([{ kind: "cited", id: "s-1" }]);
  expect(counts().appends).toBe(2);

  // A different shown set is recorded immediately.
  await log.logUsage([
    { kind: "shown", id: "s-1" },
    { kind: "shown", id: "s-3" },
  ]);
  expect(counts().appends).toBe(3);

  // After the window elapses, repeating the same shown set is recorded again.
  clock += 60_000;
  await log.logUsage([
    { kind: "shown", id: "s-1" },
    { kind: "shown", id: "s-3" },
  ]);
  expect(counts().appends).toBe(4);

  expect(lines(files.get(path) as string).length).toBe(7);
});

test("capUsageLog enforces both maxEntries and maxBytes while keeping at least the newest line", () => {
  const sample = [1, 2, 3, 4, 5].map((n) => JSON.stringify({ id: `s-${n}` })).join("\n") + "\n";

  // Entry cap trims oldest lines.
  const byCount = capUsageLog(sample, 10_000, 3);
  expect(
    byCount
      .trimEnd()
      .split("\n")
      .map((l) => (JSON.parse(l) as { id: string }).id),
  ).toEqual(["s-3", "s-4", "s-5"]);

  // Byte cap trims oldest whole lines.
  const lineLen = UTF8.encode(`${JSON.stringify({ id: "s-5" })}\n`).length;
  const byBytes = capUsageLog(sample, lineLen * 2, 100);
  expect(UTF8.encode(byBytes).length).toBeLessThanOrEqual(lineLen * 2);
  expect(
    byBytes
      .trimEnd()
      .split("\n")
      .map((l) => (JSON.parse(l) as { id: string }).id),
  ).toEqual(["s-4", "s-5"]);

  // A single line larger than maxBytes is still preserved rather than emptying the log.
  const tiny = capUsageLog(sample, 1, 100);
  expect(tiny).toBe(`${JSON.stringify({ id: "s-5" })}\n`);
});

test("append mode avoids whole-file rewrites until crossing the cap, then compacts back down", async () => {
  const path = usageLogFile("device1");
  const { log, files, counts } = makeAppendLog("device1", {
    maxBytes: 100_000,
    maxEntries: 4,
    compactFactor: 1.5, // highWaterEntries = 6
    shownDedupeWindowMs: 0,
  });

  // First 6 writes: pure O_APPEND, zero reads and zero full-file rewrites.
  for (let i = 1; i <= 6; i++) {
    await log.logUsage([{ kind: "shown", id: `s-${i}` }]);
  }
  expect(counts()).toEqual({ reads: 0, writes: 0, appends: 6, stats: 1 });
  expect(lines(files.get(path) as string).map((e) => e.id)).toEqual([
    "s-1",
    "s-2",
    "s-3",
    "s-4",
    "s-5",
    "s-6",
  ]);

  // 7th write crosses high-water (7 > 6): compacts once down to maxEntries (4).
  await log.logUsage([{ kind: "shown", id: "s-7" }]);
  expect(counts()).toEqual({ reads: 1, writes: 1, appends: 6, stats: 1 });
  expect(lines(files.get(path) as string).map((e) => e.id)).toEqual(["s-4", "s-5", "s-6", "s-7"]);

  // Subsequent writes resume pure O_APPEND without re-reading or rewriting.
  await log.logUsage([{ kind: "shown", id: "s-8" }]);
  await log.logUsage([{ kind: "shown", id: "s-9" }]);
  expect(counts()).toEqual({ reads: 1, writes: 1, appends: 8, stats: 1 });
  expect(lines(files.get(path) as string).map((e) => e.id)).toEqual([
    "s-4",
    "s-5",
    "s-6",
    "s-7",
    "s-8",
    "s-9",
  ]);
});

test("an oversized pre-existing log compacts down to maxBytes on the first write", async () => {
  const path = usageLogFile("device1");
  const { log, files, counts } = makeAppendLog("device1", {
    maxBytes: 350,
    maxEntries: 100,
    compactFactor: 1.25,
    shownDedupeWindowMs: 0,
  });

  // Seed a pre-existing bloated log (20 lines, ~2 KB).
  const legacy = Array.from({ length: 20 }, (_, i) =>
    JSON.stringify({
      at: "2026-07-01T00:00:00.000Z",
      device: "device1",
      kind: "shown",
      id: `s-old-${i}`,
    }),
  ).join("\n") + "\n";
  files.set(path, legacy);

  await log.logUsage([{ kind: "shown", id: "s-fresh" }]);

  expect(counts()).toEqual({ reads: 1, writes: 1, appends: 0, stats: 1 });
  const after = files.get(path) as string;
  expect(UTF8.encode(after).length).toBeLessThanOrEqual(350);
  const kept = lines(after).map((e) => e.id);
  expect(kept[kept.length - 1]).toBe("s-fresh");
  expect(kept.length).toBeLessThan(20);
});
