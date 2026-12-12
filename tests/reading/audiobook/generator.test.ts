import { expect, test } from "bun:test";
import {
  generateAudiobookLecture,
  startAudiobookGeneration,
  type AudiobookGeneratorDeps,
} from "../../../src/reading/audiobook/generator";
import type { AudiobookAct, AudiobookLecture } from "../../../src/reading/audiobook/types";

const book = { bookId: "ev-42", bookTitle: "The Price of Patience", focusPrompt: "Explain the causal argument" };
const titles = ["The opening puzzle", "The investment mechanism", "The comparison", "The limits", "The conclusion"];

function content(act: number): Pick<AudiobookAct, "cards" | "sentences"> {
  const page = act * 2 - 1;
  const thesisId = `act-${act}-thesis`;
  const chainId = `act-${act}-chain`;
  return {
    cards: [
      { id: thesisId, kind: "thesis", title: "Delayed returns", thesis: "Returns take time.", takeaway: "Measure the wait.", pages: [page] },
      { id: chainId, kind: "chain", title: "The causal path", steps: [{ id: "step-1", label: "Investment", detail: "Capital is committed before returns arrive." }] },
      { id: `act-${act}-evidence`, kind: "evidence", title: "The case study", quote: "Waiting sorts the investors.", pages: [page] },
    ],
    sentences: Array.from({ length: 8 }, (_, index) => ({
      id: `act-${act}-sentence-${index + 1}`,
      text: index === 0 ? `This claim comes from the case study [p.${page}].` : `Consider the consequences of a delay in act ${act}.`,
      cardId: index > 3 ? chainId : thesisId,
      ...(index > 3 ? { chainStepId: "step-1" } : {}),
      ...(index === 1 ? { page } : {}),
    })),
  };
}

function outline() {
  return titles.map((title, index) => ({ title, durationMinutes: 6, pageRange: [index * 2 + 1, index * 2 + 2] }));
}

function reply(prompt: string): string {
  const act = /Write Act (\d+):/.exec(prompt);
  if (act) return JSON.stringify(content(Number(act[1])));
  const acts = outline().map((entry, index) => index === 0 ? { ...entry, ...content(1) } : entry);
  return `\`\`\`json\n${JSON.stringify({ acts })}\n\`\`\``;
}

function existing(statuses: AudiobookAct["status"][]): AudiobookLecture {
  return {
    ...book,
    version: 1,
    createdAt: 1,
    updatedAt: 12,
    totalMinutes: 30,
    acts: outline().map((entry, index) => ({
      ...entry,
      pageRange: [entry.pageRange[0], entry.pageRange[1]],
      id: `act-${index + 1}`,
      index,
      status: statuses[index],
      ...(statuses[index] === "ready" ? content(index + 1) : { cards: [], sentences: [] }),
    })),
    pinnedQas: [],
    cursor: { actIndex: 0, sentenceIndex: 3, updatedAt: 12 },
  };
}

function fakeDeps(saved: AudiobookLecture | null = null) {
  const saves: AudiobookLecture[] = [];
  const prompts: string[] = [];
  const spineReads: number[] = [];
  let now = 100;
  const deps: Required<AudiobookGeneratorDeps> = {
    complete: async (_system, prompt) => {
      prompts.push(prompt);
      return reply(prompt);
    },
    loadLecture: async () => saved,
    saveLecture: async (lecture) => {
      saves.push(lecture);
      saved = lecture;
    },
    loadFulltext: async (bookId) => {
      expect(bookId).toBe(book.bookId);
      return { version: 1, kind: "epub", status: "ok", outline: [], pages: titles.flatMap((title) => [
        `Primary excerpt for ${title}.`, `Supporting excerpt for ${title}.`,
      ]) };
    },
    loadChapterSpineState: async (bookId) => ({
      version: 2, bookId, bookName: book.bookTitle, createdAt: 0, planStatus: "done", overviewStatus: "done",
      chapters: outline().map(({ title, pageRange }, i) => ({
        index: i + 1, title, startPage: pageRange[0], endPage: pageRange[1], status: "done",
      })),
    }),
    readSpineOverview: async () => "The mechanism comes before the comparison.",
    readChapterSpine: async (_bookId, index) => {
      spineReads.push(index);
      return `Spine ${index}: The key dependencies.`;
    },
    now: () => ++now,
  };
  return { deps, saves, prompts, spineReads, editPersisted: (lecture: AudiobookLecture) => { saved = lecture; } };
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { wait, open };
}

function statuses(lecture: AudiobookLecture) {
  return lecture.acts.map((act) => act.status);
}

test("fast start persists the outline and complete Act 1 before requesting Act 2", async () => {
  const { deps, saves, prompts, spineReads } = fakeDeps();
  const updates: AudiobookLecture[] = [];
  const run = startAudiobookGeneration({ ...book, onUpdate: (lecture) => updates.push(lecture) }, deps);
  const initial = await run.initial;
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain(book.focusPrompt);
  expect(prompts[0]).toContain("The mechanism comes before the comparison.");
  expect(prompts[0]).toContain("Spine 1: The key dependencies.");
  expect(prompts[0]).toContain("[p.1]\nPrimary excerpt for The opening puzzle.");
  expect(spineReads).toEqual([1, 2, 3, 4, 5]);
  expect(statuses(initial)).toEqual(["ready", "pending", "pending", "pending", "pending"]);
  expect(initial.acts[0].cards.map(({ kind }) => kind)).toEqual(["thesis", "chain", "evidence"]);
  expect(initial.acts[0].sentences).toHaveLength(8);
  expect(initial.acts[0].sentences[0]).toMatchObject({ page: 1, cardId: "act-1-thesis" });
  expect(initial.acts[0].sentences[1].text).toContain("[p.1]");
  expect(initial.acts[0].sentences[4]).toMatchObject({ cardId: "act-1-chain", chainStepId: "step-1" });
  expect(initial.acts.slice(1).every((act) => act.cards.length === 0 && act.sentences.length === 0)).toBe(true);
  expect(initial.acts.reduce((sum, act) => sum + act.durationMinutes, 0)).toBe(30);
  expect(initial.totalMinutes).toBe(30);
  expect(saves).toEqual([initial]);
  expect(updates).toEqual([initial]);
  await run.done;
  expect(statuses(initial)).toEqual(["ready", "pending", "pending", "pending", "pending"]);
});

test("later acts run sequentially and publish after each save", async () => {
  const { deps, saves, prompts } = fakeDeps();
  const complete = deps.complete;
  const started = gate();
  const finish = gate();
  deps.complete = async (system, prompt, signal) => {
    if (prompt.includes("Write Act 2:")) {
      started.open();
      await finish.wait;
    }
    return complete(system, prompt, signal);
  };
  const updates: string[] = [];
  const run = startAudiobookGeneration({
    ...book,
    onUpdate(lecture) {
      const count = lecture.acts.filter((act) => act.status === "ready").length;
      if (lecture.acts.some((act) => act.status === "generating")) {
        updates.push(`generating ${count + 1}`);
      } else {
        expect(saves[saves.length - 1]).toBe(lecture);
        updates.push(`ready ${count}`);
      }
    },
  }, deps);

  await started.wait;
  expect(prompts).toHaveLength(1);
  expect(saves).toHaveLength(1);
  expect(updates).toEqual(["ready 1", "generating 2"]);
  finish.open();
  const done = await run.done;
  expect(updates).toEqual(["ready 1", "generating 2", "ready 2", "generating 3", "ready 3",
    "generating 4", "ready 4", "generating 5", "ready 5"]);
  expect(prompts.slice(1).map((prompt) => /Write Act (\d+):/.exec(prompt)?.[1])).toEqual(["2", "3", "4", "5"]);
  expect(prompts[1]).toContain("[p.3]\nPrimary excerpt for The investment mechanism.");
  expect(prompts[2]).toContain("Previous act's closing narration: Consider the consequences of a delay in act 2.");
  expect(saves.map((lecture) => lecture.acts.filter((act) => act.status === "ready").length)).toEqual([1, 2, 3, 4, 5]);
  expect(saves[4]).toBe(done);
});

test("abort restores the in-flight act to pending and ignores a late model reply", async () => {
  const { deps, saves } = fakeDeps();
  const controller = new AbortController();
  const started = gate();
  const finish = gate();
  const calls: string[] = [];
  deps.complete = async (_system, prompt, signal) => {
    expect(signal).toBe(controller.signal);
    const act = /Write Act (\d+):/.exec(prompt)?.[1];
    calls.push(act ?? "outline");
    if (act === "2") {
      started.open();
      await finish.wait;
    }
    return reply(prompt);
  };
  const updates: AudiobookLecture[] = [];
  const run = startAudiobookGeneration({ ...book, signal: controller.signal, onUpdate: (value) => updates.push(value) }, deps);
  await started.wait;
  controller.abort();
  const final = await run.done;
  expect(statuses(final)).toEqual(["ready", "pending", "pending", "pending", "pending"]);
  expect(updates.map((lecture) => lecture.acts[1].status)).toEqual(["pending", "generating", "pending"]);
  expect(saves).toHaveLength(2);
  expect(saves[1]).toBe(final);
  finish.open();
  await Promise.resolve();
  expect(calls).toEqual(["outline", "2"]);
  expect(saves).toHaveLength(2);
});

test("resume generates only incomplete acts and keeps existing ready content", async () => {
  const saved = existing(["ready", "error", "ready", "generating", "pending"]);
  const { deps, prompts } = fakeDeps(saved);
  const run = startAudiobookGeneration(book, deps);
  const initial = await run.initial;
  expect(statuses(initial)).toEqual(["ready", "error", "ready", "pending", "pending"]);
  const final = await run.done;
  expect(prompts.map((prompt) => /Write Act (\d+):/.exec(prompt)?.[1])).toEqual(["2", "4", "5"]);
  expect(final.acts[0]).toBe(saved.acts[0]);
  expect(final.acts[2]).toBe(saved.acts[2]);
  expect(final.cursor).toEqual(saved.cursor);
  expect(statuses(final)).toEqual(["ready", "ready", "ready", "ready", "ready"]);
});

test("a retry started during cancellation resumes the persisted first act", async () => {
  const { deps, saves } = fakeDeps();
  const controller = new AbortController();
  const started = gate();
  const finish = gate();
  const calls: string[] = [];
  deps.complete = async (_system, prompt, signal) => {
    const act = /Write Act (\d+):/.exec(prompt)?.[1];
    calls.push(act ?? "outline");
    if (act === "2" && signal === controller.signal) {
      started.open();
      await finish.wait;
    }
    return reply(prompt);
  };
  const first = startAudiobookGeneration({ ...book, signal: controller.signal }, deps);
  await started.wait;
  const retry = startAudiobookGeneration(book, deps);
  controller.abort();
  expect(await retry.initial).toBe(await first.done);
  const final = await retry.done;
  finish.open();
  expect(calls).toEqual(["outline", "2", "2", "3", "4", "5"]);
  expect(statuses(final)).toEqual(["ready", "ready", "ready", "ready", "ready"]);
  expect(saves[saves.length - 1]).toBe(final);
});

test("fresh generation bypasses an existing lecture when resume is disabled", async () => {
  const { deps, prompts } = fakeDeps(existing(["ready", "ready", "ready", "ready", "ready"]));
  const lecture = await generateAudiobookLecture({ ...book, resume: false }, deps);
  expect(prompts).toHaveLength(5);
  expect(prompts[0]).toContain("Plan 5 or 6 acts");
  expect(lecture.createdAt).toBeGreaterThan(1);
  expect(lecture.cursor.sentenceIndex).toBe(0);
});

test("a failed act is saved as an error and later acts still finish", async () => {
  const { deps, saves } = fakeDeps();
  const complete = deps.complete;
  deps.complete = async (system, prompt, signal) => {
    if (prompt.includes("Write Act 2:")) return "not JSON";
    return complete(system, prompt, signal);
  };
  const final = await generateAudiobookLecture(book, deps);
  expect(statuses(saves[1])).toEqual(["ready", "error", "pending", "pending", "pending"]);
  expect(statuses(final)).toEqual(["ready", "error", "ready", "ready", "ready"]);
});

test("background saves preserve reader edits made while an act generates", async () => {
  const { deps, editPersisted } = fakeDeps();
  const complete = deps.complete;
  const started = gate();
  const finish = gate();
  deps.complete = async (system, prompt, signal) => {
    if (prompt.includes("Write Act 2:")) {
      started.open();
      await finish.wait;
    }
    return complete(system, prompt, signal);
  };
  const run = startAudiobookGeneration(book, deps);
  const first = await run.initial;
  await started.wait;
  const edited = structuredClone(first);
  edited.cursor = { actIndex: 0, sentenceIndex: 3, updatedAt: 103 };
  edited.acts[0].sentences[0].starred = true;
  edited.pinnedQas.push({
    id: "pin-1", actId: first.acts[0].id, sentenceId: first.acts[0].sentences[0].id,
    question: "What is the puzzle?", summary: "Delayed returns.", turns: [], createdAt: 103,
  });
  editPersisted(edited);
  finish.open();
  const final = await run.done;
  expect(final.cursor).toEqual(edited.cursor);
  expect(final.pinnedQas).toEqual(edited.pinnedQas);
  expect(final.acts[0].sentences[0].starred).toBe(true);
});
