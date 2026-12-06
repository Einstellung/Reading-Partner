// Intel's leftovers in the box (removed 2026-11): the matcher, the box-intel
// marker run through the housekeeper against the real palace row, and the store
// reading past them.

import { expect, test } from "bun:test";
import { boxIntelMarker } from "../../src/box/intel-marker";
import { isIntelLeftover } from "../../src/box/retired";
import { createBoxStore } from "../../src/box/store";
import { runHousekeeper } from "../../src/housekeeper";
import { memDisk } from "../housekeeper/fixtures";
import { mapDisk } from "../support/map-disk";

const NOW = new Date(2026, 11, 5, 4, 0).getTime();

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "b-00000000000000000000000000000000",
    boxId: "r-1",
    source: "run",
    cover: "x",
    origin: { place: "door", date: "2026-11-02" },
    needsDecision: false,
    createdAt: 1,
    state: "in-box",
    stateAt: 1,
    revision: 1,
    ...over,
  };
}

const REMOVED: Record<string, Record<string, unknown>> = {
  "a lab cable": item({ source: "cable", origin: { place: "briefing", date: "2026-10-30" }, kind: "lab:lab-7" }),
  "a cable anywhere": item({ source: "cable" }),
  "a literature run delivered to a briefing": item({ origin: { place: "briefing", date: "2026-10-30" }, kind: "research-literature" }),
  "a brief's issue": item({ kind: "brief-issue", needsDecision: true }),
  "a halted topic search": item({ kind: "topic-search-halt" }),
  "a failed topic search": item({ kind: "topic-search-failed", needsDecision: true }),
  "a topic search": item({ kind: "topic-search" }),
  "a collect round": item({ kind: "collect", needsDecision: true }),
  "an exited brief issue": item({ kind: "brief-issue", state: "dismissed" }),
};

const KEPT: Record<string, Record<string, unknown>> = {
  "a book turn": item({ source: "turn", origin: { place: "book", bookId: "abc", threadId: "t1" } }),
  "a meals turn": item({ source: "turn", origin: { place: "meals" } }),
  "a door turn": item({ source: "turn" }),
  "a talk turn": item({ source: "turn", origin: { place: "talk", outlineId: "o-1" } }),
  "a retell turn": item({ source: "turn", origin: { place: "retell", retellId: "rt-1" } }),
  "a think run": item({ kind: "think" }),
  "a memory merge": item({ kind: "adjudicate-prose" }),
  "a link intake": item({ kind: "link-intake", state: "told" }),
  "a meals photo run": item({ kind: "meals-photos" }),
  "a meals tasking run": item({ kind: "tasking", origin: { place: "meals" } }),
  "a literature run from a book": item({ kind: "research-literature", origin: { place: "book", bookId: "abc", threadId: "t1" } }),
};

test("the matcher takes every Intel shape and nothing else", () => {
  for (const [name, value] of Object.entries(REMOVED)) expect([name, isIntelLeftover(value)]).toEqual([name, true]);
  for (const [name, value] of Object.entries(KEPT)) expect([name, isIntelLeftover(value)]).toEqual([name, false]);
  for (const odd of [null, "cable", [], 3, {}, { origin: null }]) expect(isIntelLeftover(odd)).toBe(false);
});

function idOf(n: number): string {
  return `b-${n.toString(16).padStart(32, "0")}`;
}

test("box-intel: Intel's items are purged remotely, then removed; everything else stays; a second pass does nothing", async () => {
  const files: Record<string, { text: string; mtimeMs: number }> = {};
  const removed: string[] = [];
  let n = 0;
  for (const value of Object.values(REMOVED)) {
    const id = idOf(++n);
    files[`box/${id}.json`] = { text: JSON.stringify({ ...value, id }), mtimeMs: NOW };
    removed.push(`box/${id}.json`);
  }
  for (const value of Object.values(KEPT)) {
    const id = idOf(++n);
    files[`box/${id}.json`] = { text: JSON.stringify({ ...value, id }), mtimeMs: NOW };
  }
  files["box/b-not-an-item.json"] = { text: JSON.stringify(REMOVED["a lab cable"]), mtimeMs: NOW };
  files[`box/${idOf(++n)}.json`] = { text: "{ not json", mtimeMs: NOW };
  const d = memDisk(files);
  await runHousekeeper({ now: NOW, readIo: d.read, executeIo: d.exec, markers: [boxIntelMarker] });
  expect(d.log.map((l) => `${l.outcome} ${l.path}`).sort()).toEqual(removed.map((p) => `done ${p}`).sort());
  // Synced: the remote purge is asked for before the local copy goes.
  for (const path of removed) {
    expect(d.calls.indexOf(`purge ${path}`)).toBeGreaterThanOrEqual(0);
    expect(d.calls.indexOf(`purge ${path}`)).toBeLessThan(d.calls.indexOf(`remove ${path}`));
  }
  expect([...d.disk.keys()].length).toBe(Object.keys(files).length - removed.length);

  const before = d.log.length;
  await runHousekeeper({ now: NOW, readIo: d.read, executeIo: d.exec, markers: [boxIntelMarker] });
  expect(d.log.length).toBe(before);
});

test("the store reads past an Intel item an old build wrote", async () => {
  const disk = mapDisk();
  const store = createBoxStore(disk);
  const kept = await store.put({ boxId: "r-1", source: "run", cover: "kept", origin: { place: "door", date: "2026-12-01" }, kind: "think" });
  const cable = idOf(1);
  const issue = idOf(2);
  disk.files.set(`${cable}.json`, JSON.stringify({ ...REMOVED["a lab cable"], id: cable }));
  disk.files.set(`${issue}.json`, JSON.stringify({ ...REMOVED["a brief's issue"], id: issue }));
  expect((await store.list()).map((i) => i.id)).toEqual([kept.id]);
  expect(await store.openCount()).toBe(1);
  expect(await store.get(cable)).toBeNull();
  expect(await store.setState(issue, "dismissed")).toBeNull();
});
