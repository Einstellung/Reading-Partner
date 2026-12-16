// The records strategy: a JSON collection of identified records, merged one
// record at a time against the base. A record is atomic — two devices editing
// the same annotation get one of the two, not a blend of both — which is the
// difference between this and the fields strategy.

import { resolvePalace } from "../../../palace";
import type { RecordShape } from "../../../palace/merge-types";
import type { DroppedRecord } from "./contract";
import { mergeField, mergeObject } from "./fields";
import {
  chooseByContent,
  isPlainObject,
  orderIds,
  pickByContent,
  sameValue,
  type Json,
} from "./text";

export type { RecordShape };

// A tombstone log that is not where the table expects it: the per-topic memory
// directories of an older build. Lines rather than a map so that the record is
// its own identity — two devices deleting the same observation on the same day
// write identical bytes and the union holds one line, where a map would hand
// two dated versions of one fact to chooseByContent and journal the loser to
// sync-trash (pitfall 208).
const LEGACY_TOMBSTONES: RecordShape = { kind: "lines", container: null, idField: null };

/**
 * Where this file keeps its records and what identifies one, or null when it is
 * not a record file and the caller should fall back to opaque.
 *
 * The shape is the palace row's (palace/kinds.ts), read off the writers and
 * written down once beside everything else that is true of the file, so that
 * the shape and the strategy that needs it cannot drift apart. The one answer
 * not in the table is the legacy tombstone path, which strategyFor's own tail
 * still calls records.
 */
export function recordShape(path: string): RecordShape | null {
  const row = resolvePalace(path)?.row;
  if (row) return row.shape ?? null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name === "deleted-observations.jsonl" ? LEGACY_TOMBSTONES : null;
}

// The records of one file, plus the wrapper keys sitting beside them (none
// today; a field added next to the collection later must not be dropped).
export interface Collection {
  ids: string[];
  byId: Map<string, Json>;
  wrapper: { [key: string]: Json } | null;
}

// Null when the file on disk is not the shape the writer produces — a record
// without an identity, two records sharing one, a collection that turned out to
// be a scalar. The caller then falls back to opaque rather than guessing.
export function readCollection(value: Json | undefined, shape: RecordShape): Collection | null {
  if (value === undefined) return null;
  let holder: Json | undefined = value;
  let wrapper: { [key: string]: Json } | null = null;
  if (shape.container !== null) {
    if (!isPlainObject(value)) return null;
    wrapper = value;
    holder = value[shape.container];
    // A file written before the collection had anything in it.
    if (holder === undefined) holder = shape.kind === "array" ? [] : {};
  }

  const ids: string[] = [];
  const byId = new Map<string, Json>();
  if (shape.kind === "array") {
    if (!Array.isArray(holder)) return null;
    const field = shape.idField as string;
    for (const record of holder) {
      if (!isPlainObject(record)) return null;
      const id = record[field];
      if (typeof id !== "string" || id === "") return null;
      if (byId.has(id)) return null;
      ids.push(id);
      byId.set(id, record);
    }
  } else {
    if (!isPlainObject(holder)) return null;
    for (const id of Object.keys(holder)) {
      ids.push(id);
      byId.set(id, holder[id]);
    }
  }
  return { ids, byId, wrapper };
}

// JSONL: one record per line, and the line is its own identity — the events
// feedback.ts appends carry no id of their own. Blank lines are not records;
// a repeat of a line already present is the same record, not a second one.
export function lineCollection(text: string): Collection {
  const ids: string[] = [];
  const byId = new Map<string, Json>();
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.trim() === "") continue;
    if (byId.has(line)) continue;
    ids.push(line);
    byId.set(line, line);
  }
  return { ids, byId, wrapper: null };
}

export interface CollectionMerge {
  ids: string[];
  byId: Map<string, Json>;
  dropped: DroppedRecord[];
  contested: boolean;
}

// How a strategy opens up a record both sides edited instead of choosing one
// whole (messages.ts). `base` is undefined when the record is new on both
// sides. Null hands the record back to the atomic rule. It must be symmetric in
// the two sides, like everything that decides here.
export type SettleRecord = (
  id: string,
  base: Json | undefined,
  local: Json,
  remote: Json,
) => { value: Json; dropped: DroppedRecord[]; contested: boolean } | null;

// Per record, against the base. A record only one side touched is taken from
// that side; one both sides touched is settled by content and reported as
// contested; a record the base had and one side deleted goes only if the other
// side left it alone, because an edit always outranks a delete. With no base
// this is a union: nothing can be told apart from an addition, so nothing is
// removed.
export function mergeCollection(
  base: Collection | null,
  local: Collection,
  remote: Collection,
  settle?: SettleRecord,
): CollectionMerge {
  const order = orderIds(base ? base.ids : [], local.ids, remote.ids);
  const ids: string[] = [];
  const byId = new Map<string, Json>();
  const dropped: DroppedRecord[] = [];
  let contested = false;

  for (const id of order) {
    const b = base ? base.byId.get(id) : undefined;
    const l = local.byId.get(id);
    const r = remote.byId.get(id);
    const inBase = base !== null && base.byId.has(id);

    if (l !== undefined && r !== undefined) {
      if (sameValue(l, r)) {
        byId.set(id, pickByContent(l, r));
      } else if (inBase && sameValue(l, b)) {
        byId.set(id, r);
      } else if (inBase && sameValue(r, b)) {
        byId.set(id, l);
      } else {
        const settled = settle ? settle(id, inBase ? b : undefined, l, r) : null;
        if (settled !== null) {
          byId.set(id, settled.value);
          dropped.push(...settled.dropped);
          contested = contested || settled.contested;
        } else {
          // Both edited it. One version goes in the file, the other is
          // journalled so the edit that lost is still recoverable.
          const { winner, loser } = chooseByContent(l, r);
          byId.set(id, winner);
          dropped.push({ id, record: loser });
          contested = true;
        }
      }
      ids.push(id);
      continue;
    }

    const kept = l !== undefined ? l : r;
    if (!inBase) {
      // An addition, or — with no base — a record this pass cannot prove was
      // ever deleted.
      if (kept !== undefined) {
        byId.set(id, kept);
        ids.push(id);
      }
      continue;
    }
    if (kept === undefined || sameValue(kept, b)) {
      // Gone from one side and untouched on the other, or gone from both: the
      // delete stands, and the record it removed is journalled.
      dropped.push({ id, record: b });
      continue;
    }
    byId.set(id, kept);
    ids.push(id);
  }

  return { ids, byId, dropped, contested };
}

// A record both sides edited goes to whichever says it was written later, by the
// row's newerBy field (palace/kinds.ts). The time is data inside the record, so
// both devices read the same two numbers and keep the same version. Null when
// either side has no time there or the two are equal: the content tie-break
// then decides, as it does for every record file without the field.
export function newerWins(field: string): SettleRecord {
  return (id, _base, local, remote) => {
    const l = isPlainObject(local) ? local[field] : undefined;
    const r = isPlainObject(remote) ? remote[field] : undefined;
    if (typeof l !== "number" || typeof r !== "number" || l === r) return null;
    const [winner, loser] = l > r ? [local, remote] : [remote, local];
    return { value: winner, dropped: [{ id, record: loser }], contested: true };
  };
}

// The settle rule a plain records file's row asks for, if any.
export function recencyFor(path: string): SettleRecord | undefined {
  const field = resolvePalace(path)?.row.newerBy;
  return field === undefined ? undefined : newerWins(field);
}

type JsonObject = { [key: string]: Json };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isStringArray(value: Json | undefined): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function dedupeStrings(items: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

// Deterministic, symmetric, deduplicating set-union of two string lists over an
// optional base: base items still present on either side keep their base order,
// followed by additions interleaved by content hash (orderIds).
function unionStringArray(
  base: readonly string[] | undefined,
  local: readonly string[],
  remote: readonly string[],
): string[] {
  const present = new Set([...local, ...remote]);
  const keptBase = base === undefined ? [] : dedupeStrings(base).filter((item) => present.has(item));
  return orderIds(keptBase, dedupeStrings(local), dedupeStrings(remote));
}

function withoutKeys(obj: JsonObject, skip: ReadonlySet<string>): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(obj)) if (!skip.has(key)) out[key] = value;
  return out;
}

// A record both sides edited whose append-only set fields (e.g. statement
// evidence and contradictedBy) merge by set-union instead of atomic contest.
// Monotonic YYYY-MM-DD fields (e.g. lastSupported) advance to the later day
// when both sides moved them; all other fields merge three-way via mergeObject.
// Returns null if any side's record or union field has an unexpected shape,
// falling back safely to atomic record settlement.
export function mergeRecordWithUnions(
  unionFields: readonly string[],
  laterDayFields: readonly string[] = [],
): SettleRecord {
  const unionSet = new Set(unionFields);
  const laterSet = new Set(laterDayFields);
  const special = new Set([...unionFields, ...laterDayFields]);

  return (id, base, local, remote) => {
    if (!isPlainObject(local) || !isPlainObject(remote)) return null;
    if (base !== undefined && !isPlainObject(base)) return null;

    for (const field of unionFields) {
      if (local[field] !== undefined && !isStringArray(local[field])) return null;
      if (remote[field] !== undefined && !isStringArray(remote[field])) return null;
      if (base !== undefined && base[field] !== undefined && !isStringArray(base[field])) {
        return null;
      }
    }

    const fields = mergeObject(
      base === undefined ? undefined : withoutKeys(base, special),
      withoutKeys(local, special),
      withoutKeys(remote, special),
      id,
    );
    const dropped: DroppedRecord[] = [...fields.dropped];
    let contested = fields.contested;

    const mergedSpecial: { [key: string]: Json | undefined } = {};

    for (const field of unionFields) {
      const bVal = base?.[field] as string[] | undefined;
      const lVal = local[field] as string[] | undefined;
      const rVal = remote[field] as string[] | undefined;
      if (lVal === undefined && rVal === undefined) {
        if (bVal !== undefined) dropped.push({ id: `${id}.${field}`, record: bVal });
        mergedSpecial[field] = undefined;
      } else {
        mergedSpecial[field] = unionStringArray(bVal, lVal ?? [], rVal ?? []);
      }
    }

    for (const field of laterDayFields) {
      const bVal = base?.[field];
      const lVal = local[field];
      const rVal = remote[field];
      if (lVal !== undefined && rVal !== undefined && sameValue(lVal, rVal)) {
        mergedSpecial[field] = pickByContent(lVal, rVal);
      } else if (base !== undefined && sameValue(lVal, bVal)) {
        mergedSpecial[field] = rVal;
        if (rVal === undefined && bVal !== undefined) {
          dropped.push({ id: `${id}.${field}`, record: bVal });
        }
      } else if (base !== undefined && sameValue(rVal, bVal)) {
        mergedSpecial[field] = lVal;
        if (lVal === undefined && bVal !== undefined) {
          dropped.push({ id: `${id}.${field}`, record: bVal });
        }
      } else if (
        typeof lVal === "string" &&
        typeof rVal === "string" &&
        ISO_DAY.test(lVal) &&
        ISO_DAY.test(rVal)
      ) {
        mergedSpecial[field] = lVal >= rVal ? lVal : rVal;
      } else {
        const merged = mergeField(bVal, lVal, rVal, `${id}.${field}`);
        dropped.push(...merged.dropped);
        contested = contested || merged.contested;
        mergedSpecial[field] = merged.value;
      }
    }

    const keys = orderIds(
      base === undefined ? [] : Object.keys(base),
      Object.keys(local),
      Object.keys(remote),
    );
    const out: JsonObject = {};
    for (const key of keys) {
      if (unionSet.has(key) || laterSet.has(key)) {
        const v = mergedSpecial[key];
        if (v !== undefined) out[key] = v;
      } else if (fields.value[key] !== undefined) {
        out[key] = fields.value[key];
      }
    }

    const same = [local, remote].filter((side) => sameValue(side, out));
    const value = same.length === 2 ? pickByContent(local, remote) : (same[0] ?? out);
    return { value, dropped, contested };
  };
}

// The settle rule a plain records file's palace row asks for, if any.
export function settleFor(path: string): SettleRecord | undefined {
  const row = resolvePalace(path)?.row;
  if (!row) return undefined;
  if (row.unionFields && row.unionFields.length > 0) {
    return mergeRecordWithUnions(row.unionFields, row.laterDayFields ?? []);
  }
  return row.newerBy === undefined ? undefined : newerWins(row.newerBy);
}

// Rebuild the file around the merged records, keeping the wrapper's own keys —
// merged as fields — and the base's key order.
export function writeCollection(
  merged: CollectionMerge,
  shape: RecordShape,
  base: Collection | null,
  local: Collection,
  remote: Collection,
): { value: Json; dropped: DroppedRecord[]; contested: boolean } {
  const body: Json =
    shape.kind === "array"
      ? merged.ids.map((id) => merged.byId.get(id) as Json)
      : Object.fromEntries(merged.ids.map((id) => [id, merged.byId.get(id) as Json]));

  if (shape.container === null) {
    return { value: body, dropped: merged.dropped, contested: merged.contested };
  }

  const container = shape.container;
  const keysOf = (c: Collection | null): string[] =>
    c && c.wrapper ? Object.keys(c.wrapper) : [container];
  const order = orderIds(base ? keysOf(base) : [], keysOf(local), keysOf(remote));
  const out: { [key: string]: Json } = {};
  const dropped = [...merged.dropped];
  let contested = merged.contested;

  for (const key of order) {
    if (key === container) {
      out[container] = body;
      continue;
    }
    const field = mergeField(
      base?.wrapper?.[key],
      local.wrapper?.[key],
      remote.wrapper?.[key],
      key,
    );
    dropped.push(...field.dropped);
    contested = contested || field.contested;
    if (field.value !== undefined) out[key] = field.value;
  }
  if (!(container in out)) out[container] = body;
  return { value: out, dropped, contested };
}
