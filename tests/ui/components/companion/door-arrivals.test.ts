import { describe, expect, test } from "bun:test";

import { listenToThread, withArrivedRow, withUpdatedRow } from "../../../../src/ui/components/companion/door-arrivals";
import type { ThreadAppend, ThreadMessage } from "../../../../src/platform/app/threads";

function fakeBus() {
  const listeners = new Set<(a: ThreadAppend) => void>();
  return {
    listen: (l: (a: ThreadAppend) => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    append: (a: ThreadAppend) => {
      for (const l of [...listeners]) l(a);
    },
    size: () => listeners.size,
  };
}

const msg = (ts: number, text = "hi"): ThreadMessage => ({ role: "ai", text, ts });

describe("listenToThread", () => {
  test("hears an append made right after it is called, before anything renders", () => {
    // The brief's opening is appended as soon as the day's file is read; the
    // listener must already be there (door-arrivals.ts).
    const bus = fakeBus();
    const heard: ThreadMessage[] = [];
    listenToThread("door-2026-10-15", "t1", (m) => heard.push(m), bus.listen);
    bus.append({ key: "door-2026-10-15", threadId: "t1", message: msg(1, "Oct 15 brief") });
    expect(heard.map((m) => m.text)).toEqual(["Oct 15 brief"]);
  });

  test("ignores other days and other threads, and stops on undo", () => {
    const bus = fakeBus();
    const heard: ThreadMessage[] = [];
    const undo = listenToThread("door-2026-10-15", "t1", (m) => heard.push(m), bus.listen);
    bus.append({ key: "door-2026-10-14", threadId: "t1", message: msg(1) });
    bus.append({ key: "door-2026-10-15", threadId: "t2", message: msg(2) });
    undo();
    bus.append({ key: "door-2026-10-15", threadId: "t1", message: msg(3) });
    expect(heard).toEqual([]);
    expect(bus.size()).toBe(0);
  });
});

describe("withArrivedRow", () => {
  test("adds a new row and skips one already on screen", () => {
    const rows = [{ role: "user", ts: 1 }];
    expect(withArrivedRow(rows, { role: "ai", ts: 1 })).toHaveLength(2);
    expect(withArrivedRow(rows, { role: "user", ts: 1 })).toBe(rows);
  });

  test("the landed reply takes the place of a settled ai row that says something else", () => {
    // A turn's end drawn from a stale view leaves an empty settled row under
    // the reply's timestamp (docs/pitfall/1002); the landing replaces it.
    const line = { role: "user", ts: 1000, text: "Why?" };
    const empty = [line, { role: "ai", ts: 1001, text: "" }];
    const landed = { role: "ai", ts: 1001, text: "The moon." };
    const next = withArrivedRow(empty, landed);
    expect(next.map((r) => r.text)).toEqual(["Why?", "The moon."]);
    expect(next[0]).toBe(line);
    expect(next[1]).toBe(landed);
    expect(withArrivedRow([line, { role: "ai", ts: 1001, text: "The mo" }], landed).map((r) => r.text)).toEqual([
      "Why?",
      "The moon.",
    ]);
  });

  test("the landed reply is not drawn twice, and a row still streaming is left to its turn", () => {
    const same = [{ role: "user", ts: 1000, text: "Why?" }, { role: "ai", ts: 1001, text: "The moon." }];
    expect(withArrivedRow(same, { role: "ai", ts: 1001, text: "The moon." })).toBe(same);
    const streaming: { role: string; ts: number; text: string; streaming?: boolean }[] = [
      { role: "ai", ts: 1001, text: "The mo", streaming: true },
    ];
    expect(withArrivedRow(streaming, { role: "ai", ts: 1001, text: "The moon." })).toBe(streaming);
  });
});

describe("an update", () => {
  test("reaches the listener marked as one", () => {
    const bus = fakeBus();
    const heard: [string, boolean][] = [];
    listenToThread("door-2026-10-15", "t1", (m, update) => heard.push([m.text, update]), bus.listen);
    bus.append({ key: "door-2026-10-15", threadId: "t1", message: msg(1, "hel") });
    bus.append({ key: "door-2026-10-15", threadId: "t1", message: msg(1, "hello"), update: true });
    expect(heard).toEqual([
      ["hel", false],
      ["hello", true],
    ]);
  });

  test("replaces the row under its role and timestamp, and nothing else", () => {
    const first = { role: "user", ts: 1, text: "q" };
    const rows = [first, { role: "ai", ts: 1, text: "hel" }];
    const next = withUpdatedRow(rows, { role: "ai", ts: 1, text: "hello" });
    expect(next.map((r) => r.text)).toEqual(["q", "hello"]);
    expect(next[0]).toBe(first);
    expect(withUpdatedRow(rows, { role: "ai", ts: 2, text: "elsewhere" })).toBe(rows);
  });
});
