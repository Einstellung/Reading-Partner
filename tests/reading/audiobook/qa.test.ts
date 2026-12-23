import { expect, test } from "bun:test";
import {
  askAudiobookQuestion,
  AUDIOBOOK_RESUME_TOKEN,
  gateResumeToken,
  isResumeReply,
  registerAudiobookDemoHandlers,
  summarizeQaForPin,
} from "../../../src/reading/audiobook/qa";
import type { AudiobookAct, AudiobookChainCard, AudiobookQaTurn, AudiobookSentence } from "../../../src/reading/audiobook/types";

const lecture = { bookId: "ev-42", bookTitle: "The Price of Patience", focusPrompt: "Explain the causal argument" };
const card: AudiobookChainCard = {
  id: "chain-1",
  kind: "chain",
  title: "Why waiting matters",
  pages: [2],
  steps: [{ id: "step-1", label: "Finance the delay", detail: "Capital must remain available until returns arrive." }],
};
const sentence: AudiobookSentence = {
  id: "sentence-3",
  cardId: card.id,
  chainStepId: "step-1",
  text: "Only investors able to finance the delay can finish the project [p.2].",
  page: 2,
};
const act: AudiobookAct = {
  id: "act-2", index: 1, title: "The investment mechanism", subtitle: "Building the causal chain",
  status: "ready", durationMinutes: 5, pageRange: [2, 3], sourceChapters: [2], cards: [card], sentences: [sentence],
};
const prior: AudiobookQaTurn[] = [
  { role: "user", text: "What is the opening puzzle?", createdAt: 7 },
  { role: "ai", text: "Some investors finish while others drop out.", createdAt: 8 },
];
const question = "Why would some investors drop out?";
const answer = "The cost of waiting exhausts some investors' capital before returns arrive [p.2].";
const pages = {
  version: 1, status: "ok", kind: "epub", outline: [],
  pages: ["The project requires an initial outlay.", "The cost of waiting eliminates some investors.", "Returns arrive after the delay."],
} as const;

test("answers using the active lecture context and appends both turns", async () => {
  const controller = new AbortController();
  let now = 8;
  const result = await askAudiobookQuestion({ lecture, act, card, sentence, question, turns: prior, signal: controller.signal }, {
    loadFulltext: async (bookId) => {
      expect(bookId).toBe(lecture.bookId);
      return { ...pages, outline: [], pages: [...pages.pages] };
    },
    readSpineOverview: async () => "Cross-chapter theme: Patience filters capital.",
    readChapterSpine: async (_bookId, index) => `Dossier ch.${index}: Waiting mechanisms.`,
    complete: async (system, prompt, signal) => {
      expect(signal).toBe(controller.signal);
      expect(system).toContain("say when the book context is insufficient");
      for (const part of [lecture.bookTitle, lecture.focusPrompt, act.title, act.subtitle!, card.title,
        card.steps![0].detail, sentence.text, "[p.2]\nThe cost of waiting eliminates some investors.",
        "Cross-chapter theme: Patience filters capital.", "Dossier ch.2: Waiting mechanisms.",
        `Reader: ${prior[0].text}`, `AI: ${prior[1].text}`, question]) {
        expect(prompt).toContain(part);
      }
      return `  ${answer}\n`;
    },
    now: () => ++now,
  });
  expect(result).toEqual({ answer, turns: [
    ...prior,
    { role: "user", text: question, createdAt: 9 },
    { role: "ai", text: answer, createdAt: 10 },
  ] });
  expect(prior).toHaveLength(2);
});

test("uses the act's source pages when the interrupted page is out of range", async () => {
  const paused = { ...sentence, page: 99, text: "The capital requirement [p.99]." };
  const result = await askAudiobookQuestion({ lecture, act: { ...act, cards: [] }, sentence: paused, question }, {
    loadFulltext: async () => ({ ...pages, outline: [], pages: [...pages.pages] }),
    complete: async (_system, prompt) => {
      expect(prompt).toContain("[p.2]\nThe cost of waiting eliminates some investors.");
      return answer;
    },
  });
  expect(result.answer).toBe(answer);
});

test("distills a pinned Q&A takeaway to one line without modifying the exchange", async () => {
  const turns: AudiobookQaTurn[] = [...prior, { role: "user", text: question, createdAt: 9 },
    { role: "ai", text: answer, createdAt: 10 }];
  const result = await summarizeQaForPin({ actId: act.id, sentenceId: sentence.id, question, turns }, {
    complete: async (system, prompt) => {
      expect(system).toContain("one short line");
      expect(prompt).toContain(question);
      expect(prompt).toContain(answer);
      return "  Waiting    costs capital,\n\n\tso some investors leave.  ";
    },
    now: () => 20,
  });
  expect(result).toEqual({
    id: expect.any(String), actId: act.id, sentenceId: sentence.id, question,
    summary: "Waiting costs capital, so some investors leave.", turns, createdAt: 20,
  });
  expect(result.id).not.toBe("");
  expect(result.turns).not.toBe(turns);
});

test("uses the question as a one-line fallback for an empty pin summary", async () => {
  const pinned = await summarizeQaForPin({
    actId: act.id, sentenceId: sentence.id, question: "  Why do\n investors wait?  ", turns: prior,
  }, { complete: async () => " \n\t " });
  expect(pinned.summary).toBe("Why do investors wait?");
});

test("forwards streaming deltas from complete and emits demo answer deltas", async () => {
  const chunks: string[] = [];
  const result = await askAudiobookQuestion(
    { lecture, act, sentence, question, onDelta: (delta) => chunks.push(delta) },
    {
      loadFulltext: async () => ({ ...pages, outline: [], pages: [...pages.pages] }),
      complete: async (system, _prompt, _signal, onDelta) => {
        expect(system).toContain("no markdown formatting");
        onDelta?.("First part. ");
        onDelta?.("Second part.");
        return "First part. Second part.";
      },
    },
  );
  expect(chunks).toEqual(["First part. ", "Second part."]);
  expect(result.answer).toBe("First part. Second part.");

  const demoChunks: string[] = [];
  const unregister = registerAudiobookDemoHandlers({
    answerQa: async () => ({ answer: "Demo spoken reply." }),
  });
  try {
    const demoResult = await askAudiobookQuestion(
      { lecture, act, sentence, question, onDelta: (delta) => demoChunks.push(delta) },
      {},
    );
    expect(demoChunks).toEqual(["Demo spoken reply."]);
    expect(demoResult.answer).toBe("Demo spoken reply.");
  } finally {
    unregister();
  }

  const emptyChunks: string[] = [];
  const unregisterEmpty = registerAudiobookDemoHandlers({
    answerQa: async () => ({ answer: "" }),
  });
  try {
    const emptyResult = await askAudiobookQuestion(
      { lecture, act, sentence, question, onDelta: (delta) => emptyChunks.push(delta) },
      {},
    );
    expect(emptyChunks).toEqual([]);
    expect(emptyResult.answer).toBe("");
  } finally {
    unregisterEmpty();
  }
});

test("the model closing the question resumes, with nothing shown or spoken", async () => {
  const chunks: string[] = [];
  let system = "";
  const result = await askAudiobookQuestion(
    { lecture, act, sentence, question: "好，懂了", turns: prior, onDelta: (delta) => chunks.push(delta) },
    {
      loadFulltext: async () => ({ ...pages, outline: [], pages: [...pages.pages] }),
      complete: async (sys, _prompt, _signal, onDelta) => {
        system = sys;
        onDelta?.(" [[RE");
        onDelta?.("SUME]]");
        return " [[RESUME]]";
      },
    },
  );
  expect(system).toContain(AUDIOBOOK_RESUME_TOKEN);
  expect(result).toEqual({ answer: "", turns: prior, resume: true });
  expect(chunks).toEqual([]);
});

test("a demo handler can close the question too", async () => {
  const unregister = registerAudiobookDemoHandlers({ answerQa: async () => ({ answer: "", resume: true }) });
  try {
    const result = await askAudiobookQuestion({ lecture, act, sentence, question: "OK", turns: prior }, {});
    expect(result).toEqual({ answer: "", turns: prior, resume: true });
  } finally {
    unregister();
  }
});

test("the resume gate holds only what could still be the token", () => {
  const out: string[] = [];
  const gate = gateResumeToken((delta) => out.push(delta));
  gate.push("[");
  expect(out).toEqual([]);
  gate.push("p.2] The cost");
  gate.push(" of waiting.");
  expect(out).toEqual(["[p.2] The cost", " of waiting."]);
  expect(gate.resumed()).toBe(false);

  const plain: string[] = [];
  const direct = gateResumeToken((delta) => plain.push(delta));
  direct.push("Because");
  expect(plain).toEqual(["Because"]);

  const closing = gateResumeToken((delta) => plain.push(delta));
  closing.push("[[RESUME]]");
  closing.push(" anything after");
  expect(closing.resumed()).toBe(true);
  expect(plain).toEqual(["Because"]);

  expect(isResumeReply("  [[RESUME]]")).toBe(true);
  expect(isResumeReply("No, [[RESUME]]")).toBe(false);
});
