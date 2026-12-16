// Local-only, bounded diagnostic log of what memory was shown or acted on:
// one line per event, one file per device.
//
// Kept local (palace/kinds.ts: sync "local") rather than synced: syncing a
// per-device shown log caused multi-megabyte write and sync-base amplification
// without serving cross-device state. Ordinary writes use O_APPEND when the IO
// surface supplies `append`, compacting back down to the byte/entry cap only
// when the file crosses its high-water mark, and identical `shown` dumps
// repeated within a short burst window are coalesced so periodic re-assemblies
// do not spam disk.

export const USAGE_KINDS = ["shown", "cited", "rejected"] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

// One event. `id` names a statement or an observation — both, because what gets
// shown is a mix of the two and telling them apart is what the id prefix is
// for. `query` is what the recall was looking for, when the event came out of a
// search rather than out of an assembly that shows everything.
export interface UsageEntry {
  at: string; // ISO 8601
  device: string;
  kind: UsageKind;
  id: string;
  query?: string;
}

export type UsageEntryInput = Omit<UsageEntry, "at" | "device">;

export function usageLogFile(deviceId: string): string {
  return `memory-usage-${deviceId}.jsonl`;
}

// Hard bounds for the local diagnostic ring log. At ~120 bytes per line, 512 KB
// holds ~4,000 events — plenty of recent diagnostic history without unbounded
// growth. Append mode lets the file grow up to COMPACT_FACTORx before doing a
// single atomic compaction back to the cap, avoiding whole-file rewrites on
// every call.
export const USAGE_LOG_MAX_BYTES = 512 * 1024;
export const USAGE_LOG_MAX_ENTRIES = 4_000;
export const USAGE_LOG_COMPACT_FACTOR = 1.25;
// Identical pure-`shown` batches repeated within this window are dropped so
// background 15s re-assemblies do not flood the log with identical dumps.
export const USAGE_SHOWN_DEDUPE_WINDOW_MS = 60_000;

const UTF8 = new TextEncoder();

// The text to write, given what the file already holds. Pure, and the whole of
// the format: one JSON object per line, a trailing newline, and bad bytes left
// exactly where they are — a half-written line is one line a reader skips, not
// a reason to rewrite the file.
// Generic over the record: the model-call log beside this one (model-calls.ts)
// writes a different line into the same shape of file, and the format is the
// file's, not the record's.
export function appendLines<T>(prior: string, entries: readonly T[]): string {
  const head = prior && !prior.endsWith("\n") ? `${prior}\n` : prior;
  return head + entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
}

// Drop whole oldest lines off the front until what remains fits within both
// `maxEntries` and `maxBytes`. Keeps at least the newest line even if that
// single line exceeds `maxBytes`. Named on the memory-usage palace row's
// inline retention rule (palace/kinds.ts).
export function capUsageLog(
  text: string,
  maxBytes: number = USAGE_LOG_MAX_BYTES,
  maxEntries: number = USAGE_LOG_MAX_ENTRIES,
): string {
  if (text === "") return "";
  const lines = text.split("\n").filter((l) => l !== "");
  if (lines.length === 0) return "";
  const entryLimit = Math.max(1, maxEntries);
  const byteLimit = Math.max(1, maxBytes);
  if (lines.length <= entryLimit && UTF8.encode(text).length <= byteLimit) {
    return text.endsWith("\n") ? text : `${text}\n`;
  }
  const start = lines.length > entryLimit ? lines.length - entryLimit : 0;
  const kept = lines.slice(start);
  const sizes = kept.map((l) => UTF8.encode(`${l}\n`).length);
  let bytes = sizes.reduce((a, b) => a + b, 0);
  let offset = 0;
  while (offset < kept.length - 1 && bytes > byteLimit) {
    bytes -= sizes[offset] ?? 0;
    offset += 1;
  }
  return `${kept.slice(offset).join("\n")}\n`;
}

export interface UsageIo {
  // The file's text, or null when it is not there. A read that fails must
  // throw: for read-modify-write callers (compaction, model-calls.ts), answering
  // null for an unreadable file would silently drop history.
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  // Optional fast-append + stat hooks for local diagnostic logs: when present,
  // ordinary writes use O_APPEND instead of reading and rewriting the whole
  // file, and atomic compaction only runs when the file crosses its cap.
  append?(path: string, content: string): Promise<void>;
  stat?(path: string): Promise<{ size: number } | null>;
  deviceId(): string;
  now(): number;
}

export interface UsageLogOptions {
  maxBytes?: number;
  maxEntries?: number;
  compactFactor?: number;
  shownDedupeWindowMs?: number;
}

// One writer per file at a time. Callers log without awaiting: two turns
// reporting in the same tick must not race over the same file (pitfall 338).
//
// Keyed by path rather than held per log object: what two writers collide over
// is the file. The chain a writer waits on never rejects, so one write that
// failed does not take the writes queued behind it with it.
const writing = new Map<string, Promise<void>>();

/**
 * Run a file's write after every earlier one for that path has landed. Both
 * logs in this directory go through it; a caller elsewhere writing one of
 * these files behind its back is the case it cannot cover.
 */
export function writeInTurn(path: string, run: () => Promise<void>): Promise<void> {
  const result = (writing.get(path) ?? Promise.resolve()).then(run);
  const settled = result.then(
    () => {},
    () => {},
  );
  writing.set(path, settled);
  void settled.then(() => {
    // Last writer out drops the key, so this does not grow by one entry per
    // file for the life of the process.
    if (writing.get(path) === settled) writing.delete(path);
  });
  return result;
}

function dedupeBatch(entries: readonly UsageEntryInput[]): UsageEntryInput[] {
  const out: UsageEntryInput[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const key = `${e.kind}\0${e.id}\0${e.query ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

// Signature of a pure-`shown` batch, order-independent, or null if the batch
// contains any non-`shown` event (such as `cited` or `rejected`, which are
// never suppressed).
function shownBatchSignature(entries: readonly UsageEntryInput[]): string | null {
  if (entries.length === 0) return null;
  for (const e of entries) if (e.kind !== "shown") return null;
  return entries
    .map((e) => (e.query === undefined ? e.id : `${e.id}\0${e.query}`))
    .sort()
    .join("\n");
}

export interface UsageLog {
  logUsage(entries: readonly UsageEntryInput[]): Promise<void>;
}

export function createUsageLog(io: UsageIo, options?: UsageLogOptions): UsageLog {
  const maxBytes = Math.max(1, options?.maxBytes ?? USAGE_LOG_MAX_BYTES);
  const maxEntries = Math.max(1, options?.maxEntries ?? USAGE_LOG_MAX_ENTRIES);
  const compactFactor = Math.max(1, options?.compactFactor ?? USAGE_LOG_COMPACT_FACTOR);
  const dedupeWindowMs = Math.max(0, options?.shownDedupeWindowMs ?? USAGE_SHOWN_DEDUPE_WINDOW_MS);
  const highWaterBytes = Math.floor(maxBytes * compactFactor);
  const highWaterEntries = Math.ceil(maxEntries * compactFactor);

  const tracked = new Map<string, { bytes: number; lines: number }>();
  const lastShownByDevice = new Map<string, { signature: string; atMs: number }>();

  return {
    async logUsage(entries) {
      if (entries.length === 0) return;
      const device = io.deviceId();
      // A device with no identity yet would write "memory-usage-.jsonl"; the
      // identity is minted at startup, so dropping too-early calls avoids
      // stranding a nameless file on disk.
      if (!device) return;

      const unique = dedupeBatch(entries);
      if (unique.length === 0) return;

      const nowMs = io.now();
      const sig = dedupeWindowMs > 0 ? shownBatchSignature(unique) : null;
      const prevShown = lastShownByDevice.get(device);
      if (
        sig !== null &&
        prevShown !== undefined &&
        prevShown.signature === sig &&
        nowMs - prevShown.atMs >= 0 &&
        nowMs - prevShown.atMs < dedupeWindowMs
      ) {
        return;
      }
      if (sig !== null) {
        lastShownByDevice.set(device, { signature: sig, atMs: nowMs });
      }

      // Stamped now, before the wait for the writer ahead: the line says when
      // the event happened, not when its turn at the file came.
      const at = new Date(nowMs).toISOString();
      const path = usageLogFile(device);
      const lines = unique.map((e) => ({ at, device, ...e }));

      try {
        await writeInTurn(path, async () => {
          if (io.append) {
            const chunk = `${lines.map((e) => JSON.stringify(e)).join("\n")}\n`;
            const chunkBytes = UTF8.encode(chunk).length;
            let state = tracked.get(path);
            if (state === undefined) {
              const info = io.stat ? await io.stat(path) : null;
              const size = info?.size ?? 0;
              state = { bytes: size, lines: size === 0 ? 0 : Math.floor(size / 80) };
            }
            const needsCompact =
              state.bytes + chunkBytes > highWaterBytes ||
              state.lines + lines.length > highWaterEntries;
            if (!needsCompact) {
              await io.append(path, chunk);
              tracked.set(path, {
                bytes: state.bytes + chunkBytes,
                lines: state.lines + lines.length,
              });
              return;
            }
            const prior = (await io.read(path)) ?? "";
            const capped = capUsageLog(appendLines(prior, lines), maxBytes, maxEntries);
            await io.write(path, capped);
            const cappedLines = capped === "" ? 0 : capped.split("\n").filter((l) => l !== "").length;
            tracked.set(path, { bytes: UTF8.encode(capped).length, lines: cappedLines });
            return;
          }

          const prior = (await io.read(path)) ?? "";
          const capped = capUsageLog(appendLines(prior, lines), maxBytes, maxEntries);
          await io.write(path, capped);
        });
      } catch (err) {
        tracked.delete(path);
        if (sig !== null) {
          const cur = lastShownByDevice.get(device);
          if (cur && cur.signature === sig && cur.atMs === nowMs) {
            if (prevShown) lastShownByDevice.set(device, prevShown);
            else lastShownByDevice.delete(device);
          }
        }
        throw err;
      }
    },
  };
}
