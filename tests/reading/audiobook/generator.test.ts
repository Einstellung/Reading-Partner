import { expect, test } from "bun:test";
import {
  generateAudiobookLecture,
  prepareAudiobookFirstAct,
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
    getHostName: async () => "Kris",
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
  expect(prompts[0]).toContain("Plan a 5-to-7-act cross-chapter lecture show blueprint");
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

test("two-step blueprint + Act 1 loads cross-chapter sourceChapters and strips page anchors from external analogies", async () => {
  const { deps, prompts, spineReads } = fakeDeps();
  deps.complete = async (_system, prompt) => {
    prompts.push(prompt);
    const actMatch = /Write Act (\d+):/.exec(prompt);
    if (!actMatch) {
      return JSON.stringify({
        acts: titles.map((title, index) => ({
          title,
          durationMinutes: 6,
          sourceChapters: index === 0 ? [1, 4, 5] : [index + 1],
          hookQuestion: `Hook ${index + 1}?`,
          closingBridge: `Next ${index + 1}?`,
        })),
      });
    }
    const actNum = Number(actMatch[1]);
    const base = content(actNum);
    base.sentences[2] = {
      id: `act-${actNum}-ext`,
      text: "打个比方，这就像打业余网球一样 [p.99]。",
      cardId: base.cards[0].id,
      source: "external",
      page: 99,
    };
    return JSON.stringify(base);
  };

  const lecture = await startAudiobookGeneration(book, deps).initial;
  // Blueprint + Act 1 took 2 model calls.
  expect(prompts.length).toBeGreaterThanOrEqual(2);
  expect(prompts[1]).toContain("Chapter 4: The limits");
  expect(prompts[1]).toContain("Chapter 5: The conclusion");
  expect(spineReads).toContain(4);
  expect(spineReads).toContain(5);
  expect(lecture.acts[0].sourceChapters).toEqual([1, 4, 5]);
  expect(lecture.acts[0].hookQuestion).toBe("Hook 1?");
  const extSentence = lecture.acts[0].sentences[2];
  expect(extSentence.source).toBe("external");
  expect(extSentence.text).toBe("打个比方，这就像打业余网球一样。");
  expect(extSentence.page).toBeUndefined();
});

test("demand lookahead pauses once buffer is warm and prioritizes seek target before abort", async () => {
  const { deps, prompts } = fakeDeps();
  const listeners = new Set<() => void>();
  let targetActIndex = 0;
  const controller = new AbortController();

  const run = startAudiobookGeneration(
    {
      ...book,
      signal: controller.signal,
      demand: {
        lookahead: 1,
        getTargetActIndex: () => targetActIndex,
        subscribe(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
    },
    deps,
  );

  const initial = await run.initial;
  expect(statuses(initial)).toEqual(["ready", "pending", "pending", "pending", "pending"]);

  // Allow lookahead=1 from act 0 -> generates Act 2 (index 1) and stops before Act 3.
  await new Promise((r) => setTimeout(r, 25));
  expect(prompts.filter((p) => p.includes("Write Act "))).toHaveLength(1);

  // Seek straight to Act 5 (index 4): should prioritize Act 5 without generating Acts 3-4.
  targetActIndex = 4;
  for (const fn of listeners) fn();
  await new Promise((r) => setTimeout(r, 25));

  controller.abort();
  const final = await run.done;
  expect(statuses(final)).toEqual(["ready", "ready", "pending", "pending", "ready"]);
});

test("embeds custom companion hostName into Act 1 welcome and Final Act sign-off briefs", async () => {
  const { deps, prompts } = fakeDeps();
  deps.getHostName = async () => "小橘";
  deps.complete = async (_system, prompt) => {
    prompts.push(prompt);
    const actMatch = /Write Act (\d+):/.exec(prompt);
    if (!actMatch) {
      return JSON.stringify({ acts: outline() });
    }
    return JSON.stringify(content(Number(actMatch[1])));
  };
  await generateAudiobookLecture(book, deps);
  expect(prompts[0]).toContain("Host / companion name: 小橘");
  expect(prompts[1]).toContain("Write Act 1:");
  expect(prompts[1]).toContain("Host / companion name: 小橘");
  expect(prompts[1]).toContain("欢迎来到小橘讲书");
  const lastPrompt = prompts[prompts.length - 1];
  expect(lastPrompt).toContain("Write Act 5:");
  expect(lastPrompt).toContain("我是 小橘");
});

test("prepareAudiobookFirstAct generates blueprint + Act 1 and stops before Act 2", async () => {
  const { deps, prompts, saves } = fakeDeps();
  const lecture = await prepareAudiobookFirstAct(book, deps);
  expect(prompts).toHaveLength(1);
  expect(statuses(lecture)).toEqual(["ready", "pending", "pending", "pending", "pending"]);
  expect(saves).toHaveLength(1);
});

test("prepareAudiobookFirstAct is idempotent when Act 1 is already ready on disk", async () => {
  const saved = existing(["ready", "pending", "pending", "pending", "pending"]);
  const { deps, prompts, saves } = fakeDeps(saved);
  const lecture = await prepareAudiobookFirstAct(book, deps);
  expect(lecture).toBe(saved);
  expect(prompts).toHaveLength(0);
  expect(saves).toHaveLength(0);
});

test("prepareAudiobookFirstAct recovers a saved non-ready Act 1 and throws if Act 1 fails", async () => {
  const savedPending = existing(["pending", "pending", "pending", "pending", "pending"]);
  const ok = fakeDeps(savedPending);
  const recovered = await prepareAudiobookFirstAct(book, ok.deps);
  expect(ok.prompts.map((prompt) => /Write Act (\d+):/.exec(prompt)?.[1])).toEqual(["1"]);
  expect(statuses(recovered)).toEqual(["ready", "pending", "pending", "pending", "pending"]);

  const savedError = existing(["error", "pending", "pending", "pending", "pending"]);
  const fail = fakeDeps(savedError);
  fail.deps.complete = async () => "not JSON";
  await expect(prepareAudiobookFirstAct(book, fail.deps)).rejects.toThrow(
    'Could not prepare "The opening puzzle".',
  );
  expect(statuses(fail.saves[fail.saves.length - 1])).toEqual(["error", "pending", "pending", "pending", "pending"]);
});

test("act prompts put shared book context before per-act instructions and pass a book cacheKey", async () => {
  const { deps } = fakeDeps();
  const baseComplete = deps.complete;
  const calls: { prompt: string; cacheKey?: string }[] = [];
  deps.complete = async (system, prompt, signal, options) => {
    calls.push({ prompt, ...(options?.cacheKey ? { cacheKey: options.cacheKey } : {}) });
    return baseComplete(system, prompt, signal, options);
  };
  await generateAudiobookLecture(book, deps);
  const actCalls = calls.filter((c) => c.prompt.includes("Write Act "));
  expect(actCalls.length).toBeGreaterThanOrEqual(2);
  for (const call of actCalls) {
    expect(call.cacheKey).toBe(`audiobook:${book.bookId}`);
  }
  const [act2, act3] = actCalls;
  const sharedEnd = act2.prompt.indexOf("Chapter table:");
  expect(sharedEnd).toBeGreaterThan(0);
  const prefixEnd = act2.prompt.indexOf("\n\n", sharedEnd);
  expect(prefixEnd).toBeGreaterThan(sharedEnd);
  expect(act3.prompt.slice(0, prefixEnd)).toBe(act2.prompt.slice(0, prefixEnd));
  const sharedPrefix = act2.prompt.slice(0, prefixEnd);
  expect(sharedPrefix).toContain(book.bookTitle);
  expect(sharedPrefix).toContain("Global show blueprint");
  expect(sharedPrefix).toContain("Whole-book synthesis:");
  expect(sharedPrefix).toContain("Chapter table:");
  expect(act2.prompt.indexOf("Write Act 2:")).toBeGreaterThan(prefixEnd);
  expect(act3.prompt.indexOf("Previous act's closing narration:")).toBeGreaterThan(prefixEnd);
});

test("omits skipped and non-body chapters from blueprint table, dossiers, lead pages, and act context", async () => {
  const { deps, prompts, spineReads } = fakeDeps();
  const chapters = [
    { index: 1, title: "Cover", startPage: 1, endPage: 1, status: "skipped" as const },
    { index: 2, title: "Contents", startPage: 2, endPage: 2, status: "skipped" as const },
    { index: 3, title: "Preface", startPage: 3, endPage: 3, status: "done" as const },
    { index: 4, title: "Introduction", startPage: 4, endPage: 4, status: "done" as const },
    { index: 5, title: "1: Core Idea", startPage: 5, endPage: 6, status: "done" as const },
    { index: 6, title: "Glossary", startPage: 7, endPage: 7, status: "skipped" as const },
    { index: 7, title: "Bibliography", startPage: 8, endPage: 8, status: "skipped" as const },
    { index: 8, title: "Index", startPage: 9, endPage: 9, status: "skipped" as const },
    { index: 9, title: "A Note on the Author", startPage: 10, endPage: 10, status: "skipped" as const },
  ];
  deps.loadChapterSpineState = async (bookId) => ({
    version: 2,
    bookId,
    bookName: book.bookTitle,
    createdAt: 0,
    planStatus: "done",
    overviewStatus: "done",
    chapters,
  });
  deps.loadFulltext = async () => ({
    version: 1,
    kind: "epub",
    status: "ok",
    outline: [],
    pages: [
      "COVER_MARKER",
      "CONTENTS_MARKER",
      "PREFACE_MARKER",
      "INTRO_MARKER",
      "CH1_A_MARKER",
      "CH1_B_MARKER",
      "GLOSSARY_MARKER",
      "BIB_MARKER",
      "INDEX_MARKER",
      "AUTHOR_NOTE_MARKER",
    ],
  });
  await prepareAudiobookFirstAct(book, deps);
  expect(spineReads).toEqual([3, 4, 5]);
  const blueprint = prompts[0];
  expect(blueprint).toContain("ch.3 Preface");
  expect(blueprint).toContain("ch.4 Introduction");
  expect(blueprint).toContain("ch.5 1: Core Idea");
  expect(blueprint).toContain("PREFACE_MARKER");
  for (const banned of [
    "ch.1 Cover",
    "ch.2 Contents",
    "ch.6 Glossary",
    "ch.7 Bibliography",
    "ch.8 Index",
    "ch.9 A Note on the Author",
    "COVER_MARKER",
    "CONTENTS_MARKER",
    "GLOSSARY_MARKER",
    "BIB_MARKER",
    "INDEX_MARKER",
    "AUTHOR_NOTE_MARKER",
  ]) {
    expect(blueprint).not.toContain(banned);
  }
});
