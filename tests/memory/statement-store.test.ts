// The statement store (src/memory/statements/store.ts) over an in-memory file
// and a stubbed observation resolver. Run: bun test.

import { expect, test } from "bun:test";
import { localDate } from "../../src/memory/observations/files";
import { createStatementStore, STATEMENTS_FILE } from "../../src/memory/statements/store";
import type { DaySpan } from "../../src/memory/statements/dates";
import type { Statement } from "../../src/memory/statements/types";

const JULY_17 = new Date("2026-07-17T12:00:00Z").getTime();

// Two observations with spans of their own, and nothing else exists.
const OBSERVED: Record<string, DaySpan> = {
  "m-1111111111111111": { first: "2026-07-02", last: "2026-07-05" },
  "m-2222222222222222": { first: "2026-08-01", last: "2026-08-01" },
};

function makeStore() {
  const files = new Map<string, string>();
  let minted = 0;
  const store = createStatementStore({
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, content) {
      files.set(path, content);
    },
    async observationDates(id) {
      return OBSERVED[id] ?? null;
    },
    newId: () => `s-${String(++minted).padStart(16, "0")}`,
  });
  return { store, files };
}

test("a statement is dated by the span of the observations behind it", async () => {
  const { store, files } = makeStore();
  const s = await store.createStatement({
    kind: "profile",
    text: "Reads past the maths and comes back to it",
    author: "dream",
    evidence: ["m-1111111111111111", "m-2222222222222222"],
  });

  expect(s.id).toMatch(/^s-[0-9a-f]{16}$/);
  expect(s.established).toBe("2026-07-02");
  expect(s.lastSupported).toBe("2026-08-01");
  expect(s.contradictedBy).toEqual([]);
  expect(s.supersededBy).toBeUndefined();

  // The shape the records merge strategy reads: a wrapper key over records
  // carrying `id` (platform/sync/merge/records.ts).
  expect(JSON.parse(files.get(STATEMENTS_FILE) as string)).toEqual({ statements: [s] });
  expect(await store.getStatement(s.id)).toEqual(s);
  expect(await store.getStatement("s-nope")).toBeNull();
});

test("a message anchor dates a statement to the day that turn happened", async () => {
  const { store } = makeStore();
  const s = await store.createStatement({
    kind: "concern",
    text: "Has not come back to the retell",
    author: "reader",
    evidence: [`t-0123456789abcdef@thread-1:${JULY_17}`],
    expectedIntervalDays: 14,
  });
  expect(s.established).toBe(localDate(JULY_17));
  expect(s.lastSupported).toBe(localDate(JULY_17));
  expect(s.expectedIntervalDays).toBe(14);
});

// The whole point of computing the dates rather than asking for them: evidence
// nothing can date must not be quietly stamped with today.
test("evidence that cannot be dated is refused, and nothing is written", async () => {
  const { store, files } = makeStore();
  const create = (evidence: string[]) =>
    store.createStatement({ kind: "profile", text: "x", author: "dream", evidence });

  await expect(create(["m-9999999999999999"])).rejects.toThrow(/names no observation/);
  // The id-only anchor form: a real turn, no day.
  await expect(create(["t-0123456789abcdef"])).rejects.toThrow(/carries no date/);
  await expect(create(["not an anchor"])).rejects.toThrow(/carries no date/);
  await expect(create([])).rejects.toThrow(/needs evidence/);
  expect(files.has(STATEMENTS_FILE)).toBe(false);
});

test("evidence appends and de-duplicates, moves lastSupported, and never rewrites the text", async () => {
  const { store } = makeStore();
  const s = await store.createStatement({
    kind: "profile",
    text: "Reads past the maths",
    author: "dream",
    evidence: ["m-1111111111111111"],
  });
  expect(s.lastSupported).toBe("2026-07-05");

  const grown = await store.addEvidence(s.id, [
    "m-2222222222222222",
    // Already there: not appended, and not re-dated either.
    "m-1111111111111111",
  ]);
  expect(grown?.evidence).toEqual(["m-1111111111111111", "m-2222222222222222"]);
  expect(grown?.text).toBe("Reads past the maths");
  expect(grown?.lastSupported).toBe("2026-08-01");
  // First held on 2026-07-02 and still so: established does not move.
  expect(grown?.established).toBe("2026-07-02");

  expect(await store.addEvidence("s-nope", ["m-1111111111111111"])).toBeNull();
});

// Evidence arrives oldest-first as often as newest-first (a dream pass works
// through a backlog), and a statement must not look staler for having been
// given more to stand on.
test("older evidence appended later does not drag lastSupported backwards", async () => {
  const { store } = makeStore();
  const s = await store.createStatement({
    kind: "profile",
    text: "x",
    author: "dream",
    evidence: ["m-2222222222222222"],
  });
  const grown = await store.addEvidence(s.id, ["m-1111111111111111"]);
  expect(grown?.established).toBe("2026-08-01");
  expect(grown?.lastSupported).toBe("2026-08-01");
});

test("a contradiction is an observation id, appended and de-duplicated", async () => {
  const { store } = makeStore();
  const s = await store.createStatement({
    kind: "profile",
    text: "x",
    author: "dream",
    evidence: ["m-1111111111111111"],
  });

  await store.addContradiction(s.id, "m-2222222222222222");
  const after = await store.addContradiction(s.id, "m-2222222222222222");
  expect(after?.contradictedBy).toEqual(["m-2222222222222222"]);
  // It moves no date, so it is never resolved — but it must still name
  // something a reader of the list can look up.
  expect(() => store.addContradiction(s.id, "thread-1:1750000000000")).toThrow(
    /names an observation/,
  );
  expect(await store.addContradiction("s-nope", "m-2222222222222222")).toBeNull();
});

test("superseding points the old statement at the new one and changes nothing else", async () => {
  const { store } = makeStore();
  const old = await store.createStatement({
    kind: "profile",
    text: "Avoids the maths",
    author: "dream",
    evidence: ["m-1111111111111111"],
  });
  const next = await store.supersede(old.id, {
    kind: "profile",
    text: "Reads past the maths and comes back to it",
    author: "dream",
    evidence: ["m-2222222222222222"],
  });

  expect(next).not.toBeNull();
  const all = await store.listStatements();
  expect(all.map((s) => s.id)).toEqual([old.id, (next as Statement).id]);
  expect(all[0]).toEqual({ ...old, supersededBy: (next as Statement).id });
  expect(next?.established).toBe("2026-08-01");

  // Nothing to supersede means nothing is created.
  expect(await store.supersede("s-nope", { kind: "profile", text: "x", author: "dream", evidence: ["m-1111111111111111"] })).toBeNull();
  expect((await store.listStatements()).length).toBe(2);
});

// One replacement for two statements (dream/run.ts): supersede() mints it
// against the first, and the second is pointed at what came back.
test("marking a statement superseded points it at a replacement that already exists", async () => {
  const { store } = makeStore();
  const first = await store.createStatement({
    kind: "profile",
    text: "Reads past the maths",
    author: "dream",
    evidence: ["m-1111111111111111"],
  });
  const second = await store.createStatement({
    kind: "profile",
    text: "看不懂的推导先跳过",
    author: "dream",
    evidence: ["m-2222222222222222"],
  });
  const replacement = (await store.supersede(first.id, {
    kind: "profile",
    text: "Reads past the maths and comes back to it",
    author: "dream",
    evidence: ["m-1111111111111111", "m-2222222222222222"],
  })) as Statement;

  const marked = await store.markSuperseded(second.id, replacement.id);

  expect(marked).toEqual({ ...second, supersededBy: replacement.id });
  const all = await store.listStatements();
  expect(all.map((s) => s.supersededBy)).toEqual([
    replacement.id,
    replacement.id,
    undefined,
  ]);
  // Nothing but the one pointer moved: no text, no dates, no evidence.
  expect(all[1]).toEqual({ ...second, supersededBy: replacement.id });
});

test("a statement that already points somewhere is left where it points", async () => {
  const { store } = makeStore();
  const old = await store.createStatement({
    kind: "profile",
    text: "Avoids the maths",
    author: "dream",
    evidence: ["m-1111111111111111"],
  });
  const replacement = (await store.supersede(old.id, {
    kind: "profile",
    text: "Reads past the maths and comes back to it",
    author: "dream",
    evidence: ["m-2222222222222222"],
  })) as Statement;

  expect(await store.markSuperseded(old.id, "s-somewhere-else")).toBeNull();
  expect((await store.listStatements())[0].supersededBy).toBe(replacement.id);
  expect(await store.markSuperseded("s-nope", replacement.id)).toBeNull();
});

// Every statement lives in this one file, so carrying on from an empty list
// would write the file back with all of them gone.
test("a file that does not parse throws instead of emptying itself", async () => {
  const { store, files } = makeStore();
  files.set(STATEMENTS_FILE, "{ not json");
  await expect(store.listStatements()).rejects.toThrow();
  files.set(STATEMENTS_FILE, JSON.stringify({ statements: "no" }));
  await expect(store.listStatements()).rejects.toThrow(/not an array/);
  // A file written before the collection had anything in it is not corruption.
  files.set(STATEMENTS_FILE, JSON.stringify({}));
  expect(await store.listStatements()).toEqual([]);
});

// --- confirmedOn: the one date a caller may supply ---

// A line the reader kept from the old user-profile.md points at no message, so
// there is nothing to date it from (src/ui/components/settings/profile-pick.ts).
test("a reader's line with no evidence is dated by the day they confirmed it", async () => {
  const { store } = makeStore();
  const s = await store.createStatement({
    kind: "profile",
    text: "Wants the full derivation, not a diagram",
    author: "reader",
    evidence: [],
    confirmedOn: "2026-09-05",
  });
  expect(s.established).toBe("2026-09-05");
  expect(s.lastSupported).toBe("2026-09-05");
  expect(s.evidence).toEqual([]);
});

// The whole point of keeping the opening narrow: it is the reader's own words
// that cannot be dated any other way, and a dream's claim with nothing behind it
// is exactly what the computed dates exist to refuse.
test("confirmedOn is refused for a dream, and ignored when there is evidence", async () => {
  const { store, files } = makeStore();

  await expect(
    store.createStatement({
      kind: "profile",
      text: "x",
      author: "dream",
      evidence: [],
      confirmedOn: "2026-09-05",
    }),
  ).rejects.toThrow(/needs evidence/);
  expect(files.has(STATEMENTS_FILE)).toBe(false);

  // Evidence dates the statement better than the day a button was pressed.
  const dated = await store.createStatement({
    kind: "profile",
    text: "y",
    author: "reader",
    evidence: ["m-1111111111111111"],
    confirmedOn: "2026-09-05",
  });
  expect(dated.established).toBe("2026-07-02");
  expect(dated.lastSupported).toBe("2026-07-05");

  // Evidence that is only whitespace is no evidence, so the day still applies.
  const blank = await store.createStatement({
    kind: "profile",
    text: "z",
    author: "reader",
    evidence: ["  "],
    confirmedOn: "2026-09-05",
  });
  expect(blank.evidence).toEqual([]);
  expect(blank.established).toBe("2026-09-05");
});

test("a confirmedOn that is not a day is refused rather than stamped", async () => {
  const { store } = makeStore();
  await expect(
    store.createStatement({
      kind: "profile",
      text: "x",
      author: "reader",
      evidence: [],
      confirmedOn: "yesterday",
    }),
  ).rejects.toThrow(/not a day/);
});

// docs/info/88 不关注了: a concern is marked lapsed and followed again, as an
// edit — the record and its evidence stay — and only a concern can lapse.
test("setLapsed marks a concern lapsed and clears it again, and refuses a profile", async () => {
  const { store, files } = makeStore();
  const concern = await store.createStatement({
    kind: "concern",
    text: "Following AI for science",
    author: "reader",
    evidence: [`thread-1:${JULY_17}`],
  });
  const lapsed = await store.setLapsed(concern.id, true);
  expect(lapsed?.lapsed).toBe(true);
  expect(lapsed?.evidence).toEqual(concern.evidence);
  expect((await store.getStatement(concern.id))?.lapsed).toBe(true);

  const back = await store.setLapsed(concern.id, false);
  expect(back).toEqual(concern);
  expect("lapsed" in (back as Statement)).toBe(false);
  expect(JSON.parse(files.get(STATEMENTS_FILE) as string)).toEqual({ statements: [concern] });

  expect(await store.setLapsed("s-nope", true)).toBeNull();

  const profile = await store.createStatement({
    kind: "profile",
    text: "Reads English originals only",
    author: "reader",
    evidence: [`thread-1:${JULY_17}`],
  });
  await expect(store.setLapsed(profile.id, true)).rejects.toThrow("only a concern");
  expect((await store.getStatement(profile.id))?.lapsed).toBeUndefined();
});

test("concurrent createStatement and patch calls serialize per path without losing updates", async () => {
  const files = new Map<string, string>();
  let minted = 0;
  const delay = () => new Promise<void>((r) => setTimeout(r, 5));
  const io = {
    async read(path: string) {
      await delay();
      return files.get(path) ?? null;
    },
    async write(path: string, content: string) {
      await delay();
      files.set(path, content);
    },
    async observationDates(id: string) {
      return OBSERVED[id] ?? null;
    },
    newId: () => `s-${String(++minted).padStart(16, "0")}`,
  };
  const path = "statements-concurrent-test.json";
  const storeA = createStatementStore(io, path);
  const storeB = createStatementStore(io, path);

  const [first, second] = await Promise.all([
    storeA.createStatement({
      kind: "profile",
      text: "Prefers plain language first",
      author: "reader",
      evidence: ["m-1111111111111111"],
    }),
    storeB.createStatement({
      kind: "known",
      text: "Understands dot products",
      author: "dream",
      evidence: ["m-2222222222222222"],
    }),
  ]);

  const afterCreate = await storeA.listStatements();
  expect(afterCreate.map((s) => s.id)).toEqual([first.id, second.id]);

  // Concurrent evidence + contradiction mutations on the same statement keep both.
  await Promise.all([
    storeA.addEvidence(first.id, ["m-2222222222222222"]),
    storeB.addContradiction(first.id, "m-2222222222222222"),
  ]);
  const updated = await storeA.getStatement(first.id);
  expect(updated?.evidence).toEqual(["m-1111111111111111", "m-2222222222222222"]);
  expect(updated?.contradictedBy).toEqual(["m-2222222222222222"]);

  // A failing write does not poison subsequent queued mutations.
  await expect(
    storeA.createStatement({
      kind: "profile",
      text: "bad",
      author: "dream",
      evidence: ["m-9999999999999999"],
    }),
  ).rejects.toThrow(/names no observation/);
  const third = await storeB.createStatement({
    kind: "profile",
    text: "Keep the worked example when arithmetic slips",
    author: "reader",
    evidence: ["m-1111111111111111"],
  });
  expect((await storeA.listStatements()).map((s) => s.id)).toEqual([first.id, second.id, third.id]);
});
