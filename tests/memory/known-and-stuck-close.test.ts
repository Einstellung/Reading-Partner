// Regression cases from the 2026-12-20 audit of one real store (book "The
// Little Book of Generative AI Foundations", ids and wording kept): term
// questions written as permanent "does not know X" knowns, a later positive
// known left standing beside them, and stuck points that only ever accumulate.
// Run: bun test.

import { expect, test } from "bun:test";
import { memorySectionWithIds } from "../../src/memory/live/memory-section";
import { FileObservationAdapter } from "../../src/memory/observations/adapter";
import { parseObservation, serializeObservation } from "../../src/memory/observations/files";
import { validateObservationWrite } from "../../src/memory/observations/guardrails";
import {
  isGraspedProgressStuckPoint,
  openStuckPoints,
  recordsGraspedProgress,
} from "../../src/memory/observations/open-stuck";
import { ObservationFileStore } from "../../src/memory/observations/store";
import { buildObservationTools } from "../../src/memory/observations/tools";
import type { TranscriptLine } from "../../src/memory/observations/transcript";
import type { Observation } from "../../src/memory/observations/types";
import {
  isQuestionShapedNegativeKnown,
  negativeKnownTerms,
  overturnedNegativeKnownPairs,
  validateReaderKnownWrite,
} from "../../src/memory/statements/polarity";
import { repairOverturnedNegativeKnowns } from "../../src/memory/statements/repair";
import { createStatementStore, STATEMENTS_FILE } from "../../src/memory/statements/store";
import { buildStatementTools } from "../../src/memory/statements/tools";
import type { Statement } from "../../src/memory/statements/types";
import { observation as makeObs, statement as makeStmt } from "../support/memory-fixtures";
import { toolText } from "../support/tool-text";
import { JULY_17, makeFakeFs } from "./fakefs";

const BOOK = "9525cccd848527c49a2d5d9c227abb13";
const THREAD = "6af277f8-41c9-48ff-bb21-0cd968e9929d";
// The question ("什么是奇局") and, half an hour later, the paraphrase.
const ASKED_TS = 1797766596722;
const PARAPHRASED_TS = 1797768395958;

const NEG_VECTOR = makeStmt({
  id: "s-3d0f85b3992a44ae",
  kind: "known",
  author: "reader",
  text: "不知道“奇异向量”（左、右奇异向量）是什么意思。",
  evidence: [`t-3bc3300ef2154090@${THREAD}:${ASKED_TS}`, "m-7349e541e1b94388"],
  established: "2026-12-20",
  lastSupported: "2026-12-20",
});
const NEG_VALUE = makeStmt({
  id: "s-dfd2c93c77b74409",
  kind: "known",
  author: "reader",
  text: "不知道“奇异值”（提问中写作“奇局”）是什么意思。",
  evidence: [`t-3bc3300ef2154090@${THREAD}:${ASKED_TS}`, "m-7d7181f2f0e64428"],
  established: "2026-12-20",
  lastSupported: "2026-12-20",
});
const NEG_RANK = makeStmt({
  id: "s-1d7c3deb8ed04f62",
  kind: "known",
  author: "reader",
  text: "不理解矩阵的“秩”以及“独立方向数”是什么意思。",
  evidence: [`t-15b0ec661d1d4c89@c40639dd-7f8b-44d9-9c67-61879cc6199e:1797771888364`],
  established: "2026-12-20",
  lastSupported: "2026-12-20",
});
const PARAPHRASE =
  "将 p.40 的奇异向量理解为输入圆方向与拉伸后输出方向（左奇异向量），并将奇异值理解为相比变换前的拉伸倍数。";
const POS_SVD = makeStmt({
  id: "s-9d67e74f2bc24bf6",
  kind: "known",
  author: "reader",
  text: PARAPHRASE,
  evidence: [`t-91eda3b01af949cd@${THREAD}:${PARAPHRASED_TS}`],
  established: "2026-12-20",
  lastSupported: "2026-12-20",
  mastery: "reader-recalled-one-relation",
  unverified: "右奇异向量的命名、正交约束与新矩阵上的迁移",
});

function statementFiles(seed: Statement[] = []) {
  const files = new Map<string, string>();
  files.set(STATEMENTS_FILE, JSON.stringify({ statements: seed }));
  let writes = 0;
  let minted = 0;
  const store = createStatementStore({
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, content) {
      writes++;
      files.set(path, content);
    },
    async observationDates() {
      return { first: "2026-12-20", last: "2026-12-20" };
    },
    newId: () => `s-${String(++minted).padStart(16, "0")}`,
  });
  const read = () => JSON.parse(files.get(STATEMENTS_FILE)!).statements as Statement[];
  return { store, read, writes: () => writes };
}

function paraphraseTool(store: ReturnType<typeof statementFiles>["store"]) {
  const [tool] = buildStatementTools({
    store,
    message: { id: "t-91eda3b01af949cd", role: "user", ts: PARAPHRASED_TS },
    threadId: THREAD,
  });
  return tool;
}

// --- 1. A term question writes no known ---

test("a term question is refused as a known; a stated background gap is not", async () => {
  const { store, read } = statementFiles();
  const [tool] = buildStatementTools({
    store,
    message: { id: "t-3bc3300ef2154090", role: "user", ts: ASKED_TS },
    threadId: THREAD,
  });

  for (const text of [NEG_VALUE.text, NEG_VECTOR.text, NEG_RANK.text, "不清楚什么是概率密度函数。"]) {
    await expect(tool.execute({ kind: "known", text })).rejects.toThrow(/question/);
  }
  await expect(
    tool.execute({ kind: "known", text: "不懂第 95 页这段关于统计逆问题的内容是在表达什么。" }),
  ).rejects.toThrow(/question/);
  expect(read()).toEqual([]);

  await tool.execute({ kind: "known", text: "Not familiar with symbolic regression" });
  await tool.execute({ kind: "known", text: "没学过统计学" });
  expect(read().map((s) => s.text)).toEqual(["Not familiar with symbolic regression", "没学过统计学"]);
});

test("the tool no longer tells the model to write a known for a term question", () => {
  const { store } = statementFiles();
  const tool = paraphraseTool(store);
  const schema = JSON.stringify(tool.parameters);
  expect(tool.description).not.toMatch(/counts as them saying they do not know/);
  expect(tool.description).toMatch(/answer it and write nothing here/);
  expect(schema).not.toMatch(/write one when they ask what a term means/);
});

// --- 2. A positive paraphrase without `unverified` is rejected ---

test("a positive known paraphrased on the spot needs unverified or boundary", async () => {
  const { store, read } = statementFiles([NEG_VECTOR, NEG_VALUE]);
  const tool = paraphraseTool(store);

  await expect(tool.execute({ kind: "known", text: PARAPHRASE })).rejects.toThrow(/unverified/);
  // A paraphrase with no negative behind it is provisional all the same.
  await expect(
    tool.execute({ kind: "known", text: "把注意力复述为按相关度加权求和" }),
  ).rejects.toThrow(/unverified/);
  expect(read().map((s) => s.id)).toEqual([NEG_VECTOR.id, NEG_VALUE.id]);
  expect(read().every((s) => !s.supersededBy)).toBe(true);

  // A self-reported background is not a paraphrase and needs neither.
  await tool.execute({ kind: "known", text: "Familiar with reinforcement learning" });
  expect(read()).toHaveLength(3);
});

// --- 3. A positive known supersedes the matching negative knowns ---

test("a positive known retires every standing negative known on the same term", async () => {
  const { store, read } = statementFiles([NEG_VECTOR, NEG_VALUE, NEG_RANK]);
  const tool = paraphraseTool(store);

  const out = toolText(
    await tool.execute({
      kind: "known",
      text: PARAPHRASE,
      mastery: "reader-recalled-one-relation",
      unverified: "右奇异向量的命名、正交约束与新矩阵上的迁移",
    }),
  );

  const all = read();
  const written = all[all.length - 1];
  expect(written.text).toBe(PARAPHRASE);
  expect(all.find((s) => s.id === NEG_VECTOR.id)?.supersededBy).toBe(written.id);
  expect(all.find((s) => s.id === NEG_VALUE.id)?.supersededBy).toBe(written.id);
  // Rank is another concept and keeps standing.
  expect(all.find((s) => s.id === NEG_RANK.id)?.supersededBy).toBeUndefined();
  expect(out).toContain(NEG_VECTOR.id);
  expect(out).toContain(NEG_VALUE.id);
});

test("an explicit supersedes of a negative known also needs unverified, and retires the other match", async () => {
  const { store, read } = statementFiles([NEG_VECTOR, NEG_VALUE]);
  const tool = paraphraseTool(store);

  await expect(
    tool.execute({ kind: "known", text: "知道奇异值是拉伸倍数", supersedes: NEG_VALUE.id }),
  ).rejects.toThrow(/unverified/);

  await tool.execute({
    kind: "known",
    text: PARAPHRASE,
    supersedes: NEG_VALUE.id,
    boundary: "只在二维圆拉成椭圆的类比里成立",
  });
  const all = read();
  const written = all[all.length - 1];
  expect(all.find((s) => s.id === NEG_VALUE.id)?.supersededBy).toBe(written.id);
  expect(all.find((s) => s.id === NEG_VECTOR.id)?.supersededBy).toBe(written.id);
});

test("term matching is narrow: quoted or named terms of two characters or more, verbatim", () => {
  expect(negativeKnownTerms(NEG_VALUE.text)).toEqual(["奇异值", "奇局"]);
  expect(negativeKnownTerms(NEG_RANK.text)).toEqual(["独立方向数"]);
  expect(negativeKnownTerms("不清楚什么是概率密度函数。")).toEqual(["概率密度函数"]);
  expect(negativeKnownTerms("Not familiar with symbolic regression")).toEqual(["symbolic regression"]);
  // Book titles and the reader's own quoted words are not terms.
  expect(negativeKnownTerms("读不懂《贝叶斯的博弈》p.26 这句")).toEqual([]);
  expect(negativeKnownTerms("听完讲解仍说“我不懂你在说什么”")).toEqual([]);
  expect(isQuestionShapedNegativeKnown("不熟悉符号回归")).toBe(false);
  expect(
    validateReaderKnownWrite({ kind: "known", text: "不熟悉符号回归", overturnsNegative: false }),
  ).toEqual([]);
});

// --- 4. The repair for pairs already on disk ---

test("the repair retires the 2026-12-20 negatives once, and a second run writes nothing", async () => {
  const { store, read, writes } = statementFiles([NEG_VECTOR, NEG_VALUE, NEG_RANK, POS_SVD]);

  expect(overturnedNegativeKnownPairs(read())).toEqual([
    { negativeId: NEG_VECTOR.id, positiveId: POS_SVD.id },
    { negativeId: NEG_VALUE.id, positiveId: POS_SVD.id },
  ]);
  const done = await repairOverturnedNegativeKnowns(store);
  expect(done).toHaveLength(2);
  const after = read();
  expect(after.find((s) => s.id === NEG_VECTOR.id)?.supersededBy).toBe(POS_SVD.id);
  expect(after.find((s) => s.id === NEG_VALUE.id)?.supersededBy).toBe(POS_SVD.id);
  expect(after.find((s) => s.id === NEG_RANK.id)?.supersededBy).toBeUndefined();
  // Kept, text untouched.
  expect(after.find((s) => s.id === NEG_VECTOR.id)?.text).toBe(NEG_VECTOR.text);

  const before = writes();
  expect(await repairOverturnedNegativeKnowns(store)).toEqual([]);
  expect(writes()).toBe(before);
});

test("the repair leaves a pair alone unless a later reader-written positive clearly overturns it", () => {
  // The positive came first.
  const earlier = { ...POS_SVD, evidence: [`t-0@${THREAD}:${ASKED_TS - 1000}`] };
  expect(overturnedNegativeKnownPairs([NEG_VALUE, earlier])).toEqual([]);
  // Same day and nothing to order them by.
  const unordered = { ...POS_SVD, evidence: ["m-0000000000000001"] };
  expect(overturnedNegativeKnownPairs([NEG_VALUE, unordered])).toEqual([]);
  // A dream's conclusion does not outrank what the reader said.
  expect(overturnedNegativeKnownPairs([NEG_VALUE, { ...POS_SVD, author: "dream" }])).toEqual([]);
  // A recorded misconception is not understanding.
  const wrong = { ...POS_SVD, text: "误以为奇异值就是特征值" };
  expect(overturnedNegativeKnownPairs([NEG_VALUE, wrong])).toEqual([]);
  // A negative that says the reader still does not get it is not a positive.
  const still = { ...POS_SVD, text: "听完奇异值的讲解后仍不明白" };
  expect(overturnedNegativeKnownPairs([NEG_VALUE, still])).toEqual([]);
  // A later day orders them without any anchor.
  const nextDay = { ...POS_SVD, evidence: ["m-0000000000000001"], established: "2026-12-21" };
  expect(overturnedNegativeKnownPairs([NEG_VALUE, nextDay])).toEqual([
    { negativeId: NEG_VALUE.id, positiveId: POS_SVD.id },
  ]);
});

// --- 5. Stuck points close on the reader's paraphrase, never on the AI's ---

function transcript(...specs: ["user" | "ai", string][]): TranscriptLine[] {
  return specs.map(([role, anchor], i) => ({
    index: i + 1,
    anchor,
    date: "2026-12-20",
    role,
    text: role === "user" ? "reader turn" : "ai turn",
  }));
}

async function stuckFixture() {
  const { fs, files } = makeFakeFs();
  const store = new ObservationFileStore(fs, () => JULY_17);
  const adapter = new FileObservationAdapter(store, "topic-svd");
  const stuck = await adapter.retain({
    type: "stuck-point",
    bookId: BOOK,
    summary: "在 p.42 整段不理解外积项为何秩为 1",
    body: "人话重讲后尚待确认。",
  });
  const tools = buildObservationTools(adapter, {
    bookId: BOOK,
    messageLines: transcript(["ai", "t:10"], ["user", "t:20"]),
    requireAnchor: true,
  });
  const write = tools.find((t) => t.name === "observation_update")!;
  return { store, adapter, stuck, write, files };
}

const closer = (stuckId: string, over: Record<string, unknown> = {}) => ({
  action: "create",
  type: "understood-concept",
  mastery: "reader-recalled-one-relation",
  unverified: "在新矩阵上判断秩",
  summary: "读者用自己的话复述出外积项只有一个输出方向所以秩为 1",
  body: "读者自己说：每一项都只往 u_i 一个方向输出，所以秩是 1。",
  resolves: [stuckId],
  messageIndices: [2],
  ...over,
});

test("a stuck point closes on the reader's own paraphrase recorded with resolves", async () => {
  const { store, stuck, write, files } = await stuckFixture();
  expect(openStuckPoints(await store.list(), BOOK).map((o) => o.id)).toEqual([stuck.id]);

  await write.execute(closer(stuck.id));

  const all = await store.list();
  expect(openStuckPoints(all, BOOK)).toEqual([]);
  // Closing added a file and rewrote none: the stuck point is byte for byte
  // what it was.
  const closing = all.find((o) => o.resolves?.includes(stuck.id))!;
  expect(closing.mastery).toBe("reader-recalled-one-relation");
  expect(files.get(`observations/${stuck.id}.md`)).toBe(serializeObservation(stuck));
});

test("a stuck point does not close on the AI's explanation, on 懂了, or without the reader's line", async () => {
  const { store, stuck, write, adapter } = await stuckFixture();

  // Citing only the AI's line.
  await expect(write.execute(closer(stuck.id, { messageIndices: [1] }))).rejects.toThrow(/reader's own line/);
  // The AI explained it.
  await expect(
    write.execute(closer(stuck.id, { mastery: "explained-to-reader", unverified: undefined })),
  ).rejects.toThrow(/resolves|explained-to-reader/);
  // The reader said 懂了.
  await expect(
    write.execute(closer(stuck.id, { mastery: "reader-said-understood", unverified: undefined })),
  ).rejects.toThrow(/resolves|reader-said-understood/);
  // A live mount has no transcript line to cite.
  const live = buildObservationTools(adapter, { bookId: BOOK }).find((t) => t.name === "observation_update")!;
  await expect(live.execute(closer(stuck.id, { messageIndices: undefined }))).rejects.toThrow(
    /reader's own line/,
  );
  // Not on a stuck point; not on anything but a create.
  await expect(write.execute(closer(stuck.id, { type: "belief" }))).rejects.toThrow(/resolves/);
  const note = await adapter.retain({ type: "belief", bookId: BOOK, summary: "x", body: "y" });
  await expect(write.execute(closer(note.id))).rejects.toThrow(/no stuck-point/);
  await expect(
    live.execute({ action: "update", id: stuck.id, body: "closed", resolves: [stuck.id] }),
  ).rejects.toThrow(/only on create/);

  expect(openStuckPoints(await store.list(), BOOK).map((o) => o.id)).toEqual([stuck.id]);
});

test("a later relapse reopens a stuck point closed by resolves", () => {
  const stuck = makeObs({ id: "m-59fcabd467fd4342", bookId: BOOK, created: "2026-12-20" });
  const closing = makeObs({
    id: "m-aaaaaaaaaaaaaaaa",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "reader-recalled-one-relation",
    unverified: "新矩阵",
    resolves: [stuck.id],
    created: "2026-12-20",
  });
  expect(openStuckPoints([stuck, closing], BOOK)).toEqual([]);
  const relapse = makeObs({
    id: "m-bbbbbbbbbbbbbbbb",
    bookId: BOOK,
    summary: "秩又模糊了",
    body: `之前 m-aaaaaaaaaaaaaaaa 记的复述，现在又说不清。`,
    created: "2026-12-28",
  });
  expect(openStuckPoints([stuck, closing, relapse], BOOK).map((o) => o.id)).toContain(stuck.id);
  // A file written with resolves but weak mastery closes nothing.
  const weak = { ...closing, mastery: "reader-said-understood" as const };
  expect(openStuckPoints([stuck, weak], BOOK).map((o) => o.id)).toEqual([stuck.id]);
});

test("resolves round-trips through the frontmatter", () => {
  const entry = makeObs({
    id: "m-cccccccccccccccc",
    type: "understood-concept",
    bookId: BOOK,
    mastery: "verified-transfer",
    resolves: ["m-59fcabd467fd4342", "m-93e5c6fcb94f4c4b"],
  });
  const text = serializeObservation(entry);
  expect(text).toContain("resolves: m-59fcabd467fd4342, m-93e5c6fcb94f4c4b");
  expect(parseObservation(text)).toEqual(entry);
});

// --- 6. "已抓住……迁移尚待验证" is progress, not a stuck point ---

const LEGACY = [
  ["m-27c958f537e44d87", "2026-12-20：在 p.40 已抓住 SVD 寻找“经线性变换后缩放但保持正交的特定方向对”的核心直觉，方向配对细节与迁移尚待确认。"],
  ["m-7349e541e1b94388", "2026-12-20：在 p.40 用橡皮膜类比复述了输入方向与左奇异向量，正交约束与新情形迁移尚待验证。"],
  ["m-7d7181f2f0e64428", "2026-12-20：在 p.40 复述出奇异值是相比变换前的拉伸倍数，新矩阵迁移尚待验证。"],
] as const;
const STILL_CONFUSED =
  "2026-12-20：在 p.43 已理解保留高变动前 k 个分量以最小化重构损失，但仍以“信息的可分性”指代方差，需区分分散幅度与不重叠/类别可分，迁移尚待验证。";

test("legacy stuck points recording reader-grasped progress read as covered; a remaining confusion stays open", () => {
  const legacy: Observation[] = LEGACY.map(([id, summary]) =>
    makeObs({ id, bookId: BOOK, summary, created: "2026-12-20" }),
  );
  const confused = makeObs({ id: "m-d4f6077a0337464b", bookId: BOOK, summary: STILL_CONFUSED, created: "2026-12-20" });
  const stillStuck = makeObs({
    id: "m-93e5c6fcb94f4c4b",
    bookId: BOOK,
    summary: "2026-12-20：在 p.41 不理解矩阵的“秩 r”与“独立方向数”是什么意思，讲解后尚待确认。",
    created: "2026-12-20",
  });

  for (const o of legacy) expect(isGraspedProgressStuckPoint(o)).toBe(true);
  expect(isGraspedProgressStuckPoint(confused)).toBe(false);
  expect(isGraspedProgressStuckPoint(stillStuck)).toBe(false);
  expect(openStuckPoints([...legacy, confused, stillStuck], BOOK).map((o) => o.id)).toEqual([
    confused.id,
    stillStuck.id,
  ]);
  expect(recordsGraspedProgress("已理解主干，但仍不懂矩阵维度对齐")).toBe(false);
});

test("new progress is refused as a stuck point and, written as understood-concept, takes no open slot", async () => {
  const { store, write } = await stuckFixture();
  const summary = LEGACY[2][1];

  await expect(
    write.execute({ action: "create", type: "stuck-point", summary, body: "x", messageIndices: [2] }),
  ).rejects.toThrow(/not a stuck point/);
  // An existing stuck point is not refused an unrelated edit for its summary.
  expect(
    validateObservationWrite({ type: "stuck-point", previousType: "stuck-point", summary, body: "x" }),
  ).toEqual([]);

  await write.execute({
    action: "create",
    type: "understood-concept",
    mastery: "reader-recalled-one-relation",
    unverified: "缩扁与压平为 0 的情形、新矩阵上的迁移",
    summary,
    body: "读者主动复述出“奇异值就是相比之前的拉伸倍数”。",
    messageIndices: [2],
  });
  const open = openStuckPoints(await store.list(), BOOK);
  expect(open.map((o) => o.summary)).not.toContain(summary);
});

// --- 7. Stale items do not crowd out the open block ---

test("38 stale open stuck points do not push a fresh relevant one out of the open block", () => {
  const stale = Array.from({ length: 38 }, (_, i) =>
    makeObs({
      id: `m-${String(i).padStart(16, "0")}`,
      bookId: BOOK,
      summary: `2026-12-0${(i % 9) + 1}：读 p.${16 + i} 时不理解第 ${i} 个旧段落，讲解后尚待确认。`,
      created: "2026-12-03",
      updated: "2026-12-03",
    }),
  );
  const fresh = makeObs({
    id: "m-93e5c6fcb94f4c4b",
    bookId: BOOK,
    summary: "2026-12-20：在 p.41 不理解矩阵的秩与独立方向数，讲解后尚待确认。",
    created: "2026-12-20",
    updated: "2026-12-20",
  });
  const grasped = LEGACY.map(([id, summary]) =>
    makeObs({ id, bookId: BOOK, summary, created: "2026-12-20", updated: "2026-12-20" }),
  );
  const { text, shown } = memorySectionWithIds({
    statements: [],
    anchor: {
      observations: [fresh, ...grasped, ...stale],
      bookId: BOOK,
      observationSnapshot: "",
      contextText: "p.41 矩阵的秩 独立方向数",
    },
    hasObservationTools: false,
  });
  expect(shown).toContain(fresh.id);
  for (const [id] of LEGACY) expect(shown).not.toContain(id);
  expect(text).toContain("resolves");
});
