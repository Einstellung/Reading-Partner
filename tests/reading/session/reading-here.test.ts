import { describe, expect, test } from "bun:test";
import {
  bringsPassage,
  chapterAtPage,
  latestReadingHere,
  pageTextPassage,
  passageOpening,
  pickTopBlock,
  readingHere,
  readingHereText,
} from "../../../src/reading/session/reading-here";
import { enterLessonFromReading, type LessonEntryIo } from "../../../src/reading/session/lesson-entry";
import type { Thread } from "../../../src/platform/app/threads";

const PARA = "It was on a dreary night of November that I beheld the accomplishment of my toils.";
const NEXT = "How can I describe my emotions at this catastrophe, or how delineate the wretch?";

describe("pickTopBlock", () => {
  test("skips a paragraph whose last line only peeks out under the top", () => {
    const blocks = [
      { text: PARA, top: -200, bottom: 50 },
      { text: NEXT, top: 50, bottom: 300 },
    ];
    expect(pickTopBlock(blocks, 44, 900)?.text).toBe(NEXT);
  });

  test("takes a paragraph cut by the top when enough of it shows", () => {
    const blocks = [
      { text: PARA, top: -100, bottom: 200 },
      { text: NEXT, top: 200, bottom: 400 },
    ];
    expect(pickTopBlock(blocks, 44, 900)?.text).toBe(PARA);
  });

  test("passes over a heading to the prose under it", () => {
    const blocks = [
      { text: "Chapter 5", top: 100, bottom: 140 },
      { text: PARA, top: 160, bottom: 300 },
    ];
    expect(pickTopBlock(blocks, 44, 900)?.text).toBe(PARA);
  });

  test("falls back to a short block when nothing longer is on screen, and to null when nothing is", () => {
    expect(pickTopBlock([{ text: "Chapter 5", top: 100, bottom: 140 }], 44, 900)?.text).toBe("Chapter 5");
    expect(pickTopBlock([{ text: PARA, top: 1000, bottom: 1200 }], 44, 900)).toBeNull();
  });
});

describe("pageTextPassage", () => {
  const page = `${PARA}\n\n${NEXT} His limbs were in proportion, and I had selected his features as beautiful.`;
  test("the paragraph as far into the text as the view is down the page", () => {
    expect(pageTextPassage(page, 0)).toBe(PARA);
    expect(pageTextPassage(page, 0.9)).toStartWith("How can I describe");
  });
  test("nothing on an empty page", () => {
    expect(pageTextPassage("  \n ")).toBeNull();
  });
});

describe("passageOpening", () => {
  test("the first sentence or two, within the cap", () => {
    const text = `${PARA} With an anxiety that almost amounted to agony. It was already one in the morning.`;
    expect(passageOpening(text)).toBe(`${PARA} With an anxiety that almost amounted to agony.`);
    expect(passageOpening(text, 90)).toBe(PARA);
  });
  test("a run-on with no sentence end is cut with an ellipsis", () => {
    const out = passageOpening("word ".repeat(100), 60);
    expect(out.length).toBeLessThanOrEqual(61);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("the reading-here line", () => {
  const here = readingHere({ quote: `  ${PARA}\n  `, page: 37, label: "37", chapter: "Chapter 5" })!;
  test("folds the passage and keys it by page and words", () => {
    expect(here.quote).toBe(PARA);
    expect(here.key).toStartWith("37:it was on a dreary");
  });
  test("the model reads the passage quoted above the reader's words", () => {
    expect(readingHereText(here, "I'm reading here, on p.37.")).toBe(`> ${PARA}\n\nI'm reading here, on p.37.`);
  });
  test("a second press at the same place brings nothing; reading on brings the new passage", () => {
    const thread = [
      { role: "user", readingHere: here },
      { role: "ai" },
      { role: "user" },
    ];
    expect(latestReadingHere(thread)).toEqual(here);
    expect(bringsPassage(thread, readingHere({ quote: PARA, page: 37 }))).toBe(false);
    expect(bringsPassage(thread, readingHere({ quote: NEXT, page: 37 }))).toBe(true);
    expect(bringsPassage([], here)).toBe(true);
    expect(bringsPassage(thread, null)).toBe(false);
  });
});

test("chapterAtPage: the last entry at or before the page", () => {
  const outline = [
    { title: "Chapter 4", page: 32, level: 0 },
    { title: "Chapter 5", page: 37, level: 0 },
    { title: "Chapter 6", page: 42, level: 0 },
  ];
  expect(chapterAtPage(outline, 38)).toBe("Chapter 5");
  expect(chapterAtPage(outline, 37)).toBe("Chapter 5");
  expect(chapterAtPage(outline, 10)).toBeNull();
  expect(chapterAtPage(outline, null)).toBeNull();
});

describe("enterLessonFromReading", () => {
  const here = readingHere({ quote: PARA, page: 37 })!;
  const thread = (messages: Thread["messages"]): Thread =>
    ({ id: "t1", annotationId: "", book: true, path: "b", createdAt: 0, messages }) as Thread;
  function io(over: Partial<LessonEntryIo>) {
    const calls: string[] = [];
    const base: LessonEntryIo = {
      resolveBookThread: async () => ({ status: "ok", thread: thread([]) }),
      openBookCall: () => null,
      showOpenCall: () => calls.push("show"),
      openThread: async (_t, bring) => calls.push((await bring) ? "open+bring" : "open"),
      bring: () => calls.push("bring"),
      unreadable: () => calls.push("unreadable"),
    };
    return { io: { ...base, ...over }, calls };
  }

  test("opens the book's thread with the passage", async () => {
    const { io: x, calls } = io({});
    expect(await enterLessonFromReading({ bookId: "b", here: Promise.resolve(here) }, x)).toBe("brought");
    expect(calls).toEqual(["open+bring"]);
  });

  test("reopens without adding when the thread's latest passage is this one", async () => {
    const { io: x, calls } = io({
      resolveBookThread: async () => ({
        status: "ok",
        thread: thread([{ role: "user", text: "", ts: 1, readingHere: here }]),
      }),
    });
    expect(await enterLessonFromReading({ bookId: "b", here: Promise.resolve(here) }, x)).toBe("reopened");
    expect(calls).toEqual(["open"]);
  });

  test("with the book's call already open: shows it, and brings only a new passage", async () => {
    const open = { messages: [{ role: "user", readingHere: here }] };
    const same = io({ openBookCall: () => open });
    expect(await enterLessonFromReading({ bookId: "b", here: Promise.resolve(here) }, same.io)).toBe("reopened");
    expect(same.calls).toEqual(["show"]);
    const moved = io({ openBookCall: () => open });
    const next = readingHere({ quote: NEXT, page: 38 });
    expect(await enterLessonFromReading({ bookId: "b", here: Promise.resolve(next) }, moved.io)).toBe("brought");
    expect(moved.calls).toEqual(["show", "bring"]);
  });

  test("opens the thread before the passage has been read off the page", async () => {
    let read: (h: typeof here) => void = () => {};
    const pending = new Promise<typeof here>((resolve) => (read = resolve));
    const opened: string[] = [];
    const { io: x } = io({ openThread: () => opened.push("open") });
    const entering = enterLessonFromReading({ bookId: "b", here: pending }, x);
    await Promise.resolve();
    await Promise.resolve();
    expect(opened).toEqual(["open"]);
    read(here);
    expect(await entering).toBe("brought");
  });

  test("an unreadable threads file opens nothing", async () => {
    const { io: x, calls } = io({ resolveBookThread: async () => ({ status: "unreadable" }) });
    expect(await enterLessonFromReading({ bookId: "b", here: Promise.resolve(here) }, x)).toBe("unreadable");
    expect(calls).toEqual(["unreadable"]);
  });
});
