// The three-block memory paragraph of a reading turn (docs/48, 消费侧;
// src/memory/live/memory-section.ts). Run: bun test.

import { expect, test } from "bun:test";
import {
  dropCoveredObservations,
  memorySection,
  memorySectionWithIds,
} from "../../src/memory/live/memory-section";
import type { Observation } from "../../src/memory/observations/types";
import type { Statement } from "../../src/memory/statements/types";
import {
  observation as observationRecord,
  statement as statementRecord,
} from "../support/memory-fixtures";

const BOOK = "book-a";
const STUCK = "m-1111111111111111";
const READ = "m-2222222222222222";

// The wording and the dates below are what the rendered paragraph is asserted
// against, so they are spelled out here rather than taken from the fixture.
function statement(over: Partial<Statement> & { id: string }): Statement {
  return statementRecord({
    text: "wants the full derivation, not a picture",
    established: "2026-08-01",
    lastSupported: "2026-08-20",
    ...over,
  });
}

function observation(over: Partial<Observation> & { id: string }): Observation {
  return observationRecord({
    summary: "stuck on the softmax scaling",
    body: "",
    bookId: BOOK,
    ...over,
  });
}

const line = (id: string, summary = "a thing that happened", type = "stuck-point") =>
  `- [${type}] ${summary} (updated 2026-08-01, id ${id})`;

test("the three blocks come out in order: statements, what is open, observations", () => {
  const out = memorySection({
    statements: [statement({ id: "s-a" })],
    anchor: {
      observations: [observation({ id: STUCK })],
      bookId: BOOK,
      observationSnapshot: line(READ, "asked about entropy", "belief"),
    },
    hasObservationTools: true,
  });
  const at = (needle: string) => out.indexOf(needle);
  expect(at("wants the full derivation")).toBeGreaterThanOrEqual(0);
  expect(at("wants the full derivation")).toBeLessThan(at("stuck on the softmax scaling"));
  expect(at("stuck on the softmax scaling")).toBeLessThan(at("asked about entropy"));
});

test("each statement carries its id, and the reader's own come before the concluded ones", () => {
  const out = memorySection({
    statements: [
      statement({ id: "s-guessed", text: "reads past the maths" }),
      statement({ id: "s-said", text: "no diagrams", author: "reader" }),
    ],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(out).toContain("- no diagrams (id s-said)");
  expect(out).toContain("- reads past the maths (id s-guessed)");
  expect(out.indexOf("no diagrams")).toBeLessThan(out.indexOf("reads past the maths"));
});

// A stated way of explaining ("plain words first") held only on the turns where
// the reader repeated it (2026-12-20); the footer says it holds on every answer.
test("the profile footer applies a stated explaining preference without being asked again", () => {
  const out = memorySection({
    statements: [statement({ id: "s-said", text: "plain words first, no examples up front", author: "reader" })],
    hasObservationTools: false,
  });
  expect(out).toContain("explain things the way they have asked to have them explained — on every answer,\nwithout their asking again");
});

test("superseded statements, concerns and empty text are not in the block", () => {
  const out = memorySection({
    statements: [
      statement({ id: "s-old", text: "used to want pictures", supersededBy: "s-new" }),
      statement({ id: "s-concern", text: "watching the RL papers", kind: "concern" }),
      statement({ id: "s-blank", text: "   " }),
    ],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(out).toBe("");
});

// No block, not an empty one: a heading over nothing spends the window saying
// there is nothing to say, and reads as a fact about the reader.
test("a block with nothing in it does not appear at all", () => {
  const out = memorySection({
    statements: [],
    anchor: {
      observations: [observation({ id: STUCK })],
      bookId: BOOK,
      observationSnapshot: "",
    },
    hasObservationTools: false,
  });
  expect(out).not.toMatch(/known about this reader/i);
  expect(out).toContain("Still open in this book");
  expect(out.startsWith("Still open")).toBe(true);
});

test("redundant belief/understood observations covered by a printed known statement are left out, while stuck-points stay", () => {
  const snapshot = [
    line(READ, "explained attention back", "understood-concept"),
    line(STUCK, "stuck on softmax", "stuck-point"),
  ].join("\n\n");
  const out = memorySection({
    statements: [
      statement({
        id: "s-a",
        kind: "known",
        text: "already understands attention scaling",
        evidence: [READ],
      }),
    ],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: snapshot,
    },
    hasObservationTools: false,
  });
  expect(out).not.toContain("explained attention back");
  expect(out).toContain("stuck on softmax");
});

test("a profile statement never blacks out stuck-points, cannot-explain, or corrections", () => {
  const cannotExplain = "m-4444444444444444";
  const correction = "m-5555555555555555";
  const snapshot = [
    line(STUCK, "stuck on softmax", "stuck-point"),
    line(cannotExplain, "cannot explain multi-head split", "cannot-explain"),
    line(correction, "do not switch away from the rotation example", "correction"),
  ].join("\n\n");
  const out = memorySection({
    statements: [
      statement({
        id: "s-prof",
        kind: "profile",
        text: "likes asking why designs work",
        evidence: [STUCK, cannotExplain, correction],
      }),
    ],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: snapshot,
    },
    hasObservationTools: false,
  });
  expect(out).toContain("stuck on softmax");
  expect(out).toContain("cannot explain multi-head split");
  expect(out).toContain("do not switch away from the rotation example");
});

test("a superseded statement stops covering its evidence", () => {
  const snapshot = line(READ, "explained attention back", "understood-concept");
  const covering = statement({
    id: "s-a",
    kind: "known",
    text: "already understands attention",
    evidence: [READ],
  });
  const out = memorySection({
    statements: [{ ...covering, supersededBy: "s-b" }],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: snapshot,
    },
    hasObservationTools: false,
  });
  expect(out).toContain("explained attention back");
});

// The standing statements are about the reader and not about the material
// (docs/48): they ride a turn with nothing on the desk to be stuck in, where the
// other two blocks have nothing to be about. Only the observation tools' own
// paragraph joins them, because the tools do ride such a turn.
test("with no anchor the profile still prints and the book's blocks do not", () => {
  const out = memorySection({
    statements: [statement({ id: "s-said", text: "no diagrams", author: "reader" })],
    hasObservationTools: false,
  });
  expect(out).toBe(
    memorySection({
      statements: [statement({ id: "s-said", text: "no diagrams", author: "reader" })],
      anchor: { observations: [observation({ id: STUCK })], bookId: BOOK, observationSnapshot: "" },
      hasObservationTools: false,
    }).split("\n\nStill open in this book")[0],
  );
  expect(out).toContain("- no diagrams (id s-said)");
  expect(out).not.toContain("Still open in this book");
});

test("dropping a covered belief/understood entry takes its body and leaves protected entries alone", () => {
  const snapshot = [
    `${line(READ, "explained attention back", "understood-concept")}\nThe body of the covered one.\n- a bullet in it`,
    `${line(STUCK, "stuck on softmax", "stuck-point")}\nThe body of the open one.`,
  ].join("\n\n");
  const kept = dropCoveredObservations(snapshot, new Set([READ, STUCK]));
  expect(kept).toBe(`${line(STUCK, "stuck on softmax", "stuck-point")}\nThe body of the open one.`);
});

test("nothing covered leaves the snapshot byte for byte", () => {
  const snapshot = `${line(READ)}\nbody\n\n${line(STUCK)}`;
  expect(dropCoveredObservations(snapshot, new Set())).toBe(snapshot);
  expect(dropCoveredObservations(snapshot, new Set(["m-9999999999999999"]))).toBe(snapshot);
});

// --- what the turn showed ----------------------------------------------------

// The usage log's line is a claim about what printed (docs/48), so the ids come
// out of the same pass as the text: in print order, and only what survived.
test("the ids are every statement and observation the paragraph printed, in order", () => {
  const { text, shown } = memorySectionWithIds({
    statements: [statement({ id: "s-said", text: "no diagrams", author: "reader" })],
    anchor: {
      observations: [observation({ id: STUCK })],
      bookId: BOOK,
      observationSnapshot: line(READ, "asked about entropy", "belief"),
    },
    hasObservationTools: true,
  });
  expect(shown).toEqual(["s-said", STUCK, READ]);
  for (const id of shown) expect(text).toContain(id);
});

test("a statement the pass gave up shows nothing, and neither does an empty desk", () => {
  const { shown } = memorySectionWithIds({ statements: [], hasObservationTools: false });
  expect(shown).toEqual([]);
});

test("a superseded statement is not shown, and neither is a concern", () => {
  const { shown } = memorySectionWithIds({
    statements: [
      statement({ id: "s-old", text: "used to want pictures", supersededBy: "s-new" }),
      statement({ id: "s-concern", text: "watching the RL papers", kind: "concern" }),
      statement({ id: "s-standing" }),
    ],
    hasObservationTools: false,
  });
  expect(shown).toEqual(["s-standing"]);
});

// A redundant non-protected entry covered by a printed known statement is
// dropped from the snapshot, so it was not put in front of the reader and is
// not logged as shown.
test("an observation dropped as covered is not among the ids", () => {
  const covered = "m-3333333333333333";
  const { text, shown } = memorySectionWithIds({
    statements: [
      statement({
        id: "s-a",
        kind: "known",
        text: "already mastered attention",
        evidence: [covered],
      }),
    ],
    anchor: {
      observations: [],
      bookId: BOOK,
      observationSnapshot: [
        line(covered, "already read attention", "understood-concept"),
        line(READ, "asked about entropy", "belief"),
      ].join("\n"),
    },
    hasObservationTools: false,
  });
  expect(shown).toEqual(["s-a", READ]);
  expect(text).not.toContain(covered);
});
