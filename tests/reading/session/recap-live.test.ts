import { beforeEach, expect, spyOn, test } from "bun:test";

import * as model from "../../../src/ai/model-call";
import * as locale from "../../../src/i18n/locale";
import { onFileWritten } from "../../../src/platform/app/atomic-fs";
import { appendMessage, flushThreads, rebuildThreadStoreForTests, threadFileName } from "../../../src/platform/app/threads";
import { readRecap, startRecapJobs } from "../../../src/reading/session/recap-live";
import { recapFile } from "../../../src/reading/session/recap";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";

let disk: FakeDisk;
beforeEach(() => {
  disk = installAppData();
  rebuildThreadStoreForTests();
});

async function waitForFile(path: string, act: () => void): Promise<void> {
  let resolveWrite!: () => void;
  const firstWrite = new Promise<void>((resolve) => { resolveWrite = resolve; });
  const stop = onFileWritten((file) => {
    if (file === path) resolveWrite();
  });
  try {
    act();
    await firstWrite;
  } finally {
    stop();
  }
}

test("the home only reads, and a new exchange discards the in-flight answer and can clear the recap", async () => {
  const bookId = "recap-live-book";
  const threadId = "recap-live-thread";
  const path = recapFile(bookId);
  const now = 1_800_000_000_000;
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const language = spyOn(locale, "getLocale").mockReturnValue("en");
  disk.files.set(threadFileName(bookId), JSON.stringify({ threads: {
    [threadId]: {
      id: threadId, path: bookId, book: true, annotationId: "", createdAt: now - 100,
      messages: [{ role: "user", text: "Why does the election need a quorum?", ts: now - 60 }],
    },
  } }));

  let resolveObsolete!: (answer: string) => void;
  let notifyRunning!: () => void;
  const obsolete = new Promise<string>((resolve) => { resolveObsolete = resolve; });
  const running = new Promise<void>((resolve) => { notifyRunning = resolve; });
  const call = spyOn(model, "callModel")
    .mockResolvedValueOnce("why elections need a quorum")
    .mockImplementationOnce(() => {
      notifyRunning();
      return obsolete;
    })
    .mockResolvedValueOnce("none");

  const jobs = startRecapJobs();
  try {
    jobs.setBook(null);
    expect(await readRecap(bookId, "en")).toBeNull();
    expect(call).not.toHaveBeenCalled();

    jobs.setBook(bookId);
    await waitForFile(path, () => jobs.setBook(null));
    expect(await readRecap(bookId, "en")).toEqual({ bookId, threadId, topic: "why elections need a quorum", createdAt: now });
    expect(await readRecap(bookId, "fr")).toBeNull();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0][0]).toBe("distill");

    jobs.setBook(bookId);
    appendMessage(bookId, threadId, { role: "user", text: "Could two majorities overlap?", ts: now });
    jobs.setBook(null);
    await running;
    expect(await readRecap(bookId, "en")).toBeNull();
    expect(call).toHaveBeenCalledTimes(2);

    await waitForFile(path, () => {
      appendMessage(bookId, threadId, { role: "ai", text: "They must share a voter, so two candidates cannot both win.", ts: now });
      // Let the zero-delay followup timer fire while the obsolete call is
      // still in flight, and keep the clock in the same millisecond.
      setTimeout(() => resolveObsolete("whether two majorities overlap"), 10);
    });
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls[1][4].signal.aborted).toBe(true);
    expect(call.mock.calls[2][3]).toContain("They must share a voter");
    expect(await readRecap(bookId, "en")).toBeNull();
    expect(JSON.parse(disk.files.get(path) ?? "{}")).not.toHaveProperty("recap");
    expect(disk.writes.filter((file) => file === path)).toHaveLength(2);
  } finally {
    jobs.stop();
    clock.mockRestore();
    call.mockRestore();
    language.mockRestore();
    await flushThreads();
  }
});

test("a reply that breaks the phrase contract writes nothing", async () => {
  const bookId = "recap-live-breach";
  const threadId = "recap-live-breach-thread";
  const now = 1_800_000_000_000;
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const language = spyOn(locale, "getLocale").mockReturnValue("zh-CN");
  disk.files.set(threadFileName(bookId), JSON.stringify({ threads: {
    [threadId]: {
      id: threadId, path: bookId, book: true, annotationId: "", createdAt: now - 100,
      messages: [{ role: "user", text: "特征值是什么意思？", ts: now - 60 }],
    },
  } }));
  let answered!: () => void;
  const called = new Promise<void>((resolve) => { answered = resolve; });
  const call = spyOn(model, "callModel").mockImplementation(async () => {
    answered();
    return "上次我们聊到了特征值。";
  });
  const jobs = startRecapJobs();
  try {
    jobs.setBook(bookId);
    jobs.setBook(null);
    await called;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(call).toHaveBeenCalledTimes(1);
    expect(disk.files.has(recapFile(bookId))).toBe(false);
    expect(await readRecap(bookId, "zh-CN")).toBeNull();
  } finally {
    jobs.stop();
    clock.mockRestore();
    call.mockRestore();
    language.mockRestore();
    await flushThreads();
  }
});
