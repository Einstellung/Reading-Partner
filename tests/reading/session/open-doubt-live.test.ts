import { beforeEach, expect, spyOn, test } from "bun:test";

import * as model from "../../../src/ai/model-call";
import * as locale from "../../../src/i18n/locale";
import { onFileWritten } from "../../../src/platform/app/atomic-fs";
import { appendMessage, flushThreads, rebuildThreadStoreForTests, threadFileName } from "../../../src/platform/app/threads";
import { seedReadingPosition } from "../../../src/reading/reading-position";
import { readOpenDoubt, startOpenDoubtJobs } from "../../../src/reading/session/open-doubt-live";
import { openDoubtFile } from "../../../src/reading/session/open-doubt";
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

test("the home only reads, and a new exchange discards the in-flight answer and can clear the doubt", async () => {
  const bookId = "open-doubt-live-book";
  const threadId = "open-doubt-live-thread";
  const path = openDoubtFile(bookId);
  const now = 1_800_000_000_000;
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const language = spyOn(locale, "getLocale").mockReturnValue("en");
  disk.files.set(threadFileName(bookId), JSON.stringify({ threads: {
    [threadId]: {
      id: threadId, path: bookId, book: true, annotationId: "", createdAt: now - 100,
      messages: [{ role: "user", text: "Why does the election need a quorum?", ts: now - 60 }],
    },
  } }));
  seedReadingPosition(bookId, { pageIndex: 36, scale: "auto", scrollMode: 0 });

  let resolveObsolete!: (answer: string) => void;
  let notifyRunning!: () => void;
  const obsolete = new Promise<string>((resolve) => { resolveObsolete = resolve; });
  const running = new Promise<void>((resolve) => { notifyRunning = resolve; });
  const call = spyOn(model, "callModel")
    .mockResolvedValueOnce("Still wondering why the election needs a quorum?")
    .mockImplementationOnce(() => {
      notifyRunning();
      return obsolete;
    })
    .mockResolvedValueOnce("none");

  const jobs = startOpenDoubtJobs();
  try {
    jobs.setBook(null);
    expect(await readOpenDoubt(bookId, "en")).toBeNull();
    expect(call).not.toHaveBeenCalled();

    jobs.setBook(bookId);
    await waitForFile(path, () => jobs.setBook(null));
    expect(await readOpenDoubt(bookId, "en")).toMatchObject({ bookId, threadId, page: 37 });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0][0]).toBe("distill");

    jobs.setBook(bookId);
    appendMessage(bookId, threadId, { role: "user", text: "Could two majorities overlap?", ts: now });
    jobs.setBook(null);
    await running;
    expect(await readOpenDoubt(bookId, "en")).toBeNull();
    expect(call).toHaveBeenCalledTimes(2);

    await waitForFile(path, () => {
      appendMessage(bookId, threadId, { role: "ai", text: "They must share a voter, so two candidates cannot both win.", ts: now });
      // Let the zero-delay followup timer fire while the obsolete call is
      // still in flight, and keep the clock in the same millisecond.
      setTimeout(() => resolveObsolete("Still wondering whether two majorities overlap?"), 10);
    });
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls[1][4].signal.aborted).toBe(true);
    expect(call.mock.calls[2][3]).toContain("They must share a voter");
    expect(await readOpenDoubt(bookId, "en")).toBeNull();
    expect(JSON.parse(disk.files.get(path) ?? "{}")).not.toHaveProperty("doubt");
    expect(disk.writes.filter((file) => file === path)).toHaveLength(2);
  } finally {
    jobs.stop();
    seedReadingPosition(bookId, null);
    clock.mockRestore();
    call.mockRestore();
    language.mockRestore();
    await flushThreads();
  }
});
