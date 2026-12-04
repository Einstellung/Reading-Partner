import { callModel } from "../../ai/model-call";
import { getLocale, type Locale } from "../../i18n/locale";
import { loadAnnotations } from "../../platform/app/annotations";
import { readTextOrNull, writeTextAtomic } from "../../platform/app/atomic-fs";
import { annotationPage, isPageMark } from "../../platform/app/reader-contract";
import { getViewState } from "../../platform/app/storage";
import { getThread, loadThreads, onThreadMessage } from "../../platform/app/threads";
import { lastReadingPosition } from "../reading-position";
import { readingTurns } from "../turn/live-turns";
import {
  OPEN_DOUBT_IDLE_MS,
  openDoubtDue,
  openDoubtFile,
  openDoubtInput,
  openDoubtPrompt,
  openDoubtRevision,
  parseOpenDoubtCheck,
  parseOpenDoubtLine,
  recentDiscussion,
  validOpenDoubt,
  type OpenDoubt,
  type OpenDoubtCheck,
} from "./open-doubt";

const BUSY_RECHECK_MS = 5_000;
const CALL_TIMEOUT_MS = 60_000;

async function readCheck(bookId: string): Promise<OpenDoubtCheck | null> {
  try {
    const raw = await readTextOrNull(openDoubtFile(bookId));
    return raw === null ? null : parseOpenDoubtCheck(JSON.parse(raw));
  } catch {
    // The reminder is rebuildable from the discussion.
    return null;
  }
}

export async function readOpenDoubt(bookId: string, locale: Locale): Promise<OpenDoubt | null> {
  const check = await readCheck(bookId);
  if (!check?.doubt || check.locale !== locale) return null;
  await loadThreads(bookId);
  const thread = getThread(bookId, check.threadId);
  return validOpenDoubt(check, bookId, locale, thread ? await openDoubtRevision(thread) : null, Date.now());
}

interface BookJob {
  lastActivity: number | null;
  generation: number;
  left: boolean;
  pending?: ReturnType<typeof setTimeout>;
  inFlight?: AbortController;
  pages: Map<string, { stamp: number; page: number }>;
}

/** The shell reports reader transitions. A home read never enters this queue. */
export function startOpenDoubtJobs() {
  const jobs = new Map<string, BookJob>();
  let active: string | null = null;

  function schedule(bookId: string, job: BookJob, delay: number): void {
    clearTimeout(job.pending);
    job.pending = setTimeout(() => {
      job.pending = undefined;
      void run(bookId, job).catch((error: unknown) => console.warn("open doubt check failed", error));
    }, delay);
  }

  async function run(bookId: string, job: BookJob): Promise<void> {
    const now = Date.now();
    if (job.inFlight || !openDoubtDue({ enabled: true, left: job.left, lastActivity: job.lastActivity, now })) return;

    const generation = job.generation;
    const controller = new AbortController();
    job.inFlight = controller;
    const current = () => !controller.signal.aborted;
    const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
    try {
      const [threads, previous] = await Promise.all([loadThreads(bookId), readCheck(bookId)]);
      const discussion = recentDiscussion(Object.values(threads), now);
      if (!current() || !discussion) return;
      const { thread, readerIndex } = discussion;
      if (readingTurns().has(thread.id)) {
        schedule(bookId, job, BUSY_RECHECK_MS);
        return;
      }

      const locale = getLocale();
      const revision = await openDoubtRevision(thread);
      if (!current() || (previous?.threadId === thread.id && previous.revision === revision && previous.locale === locale)) return;

      const parent = thread.parentThreadId ? threads[thread.parentThreadId] : undefined;
      const markId = thread.annotationId || parent?.annotationId;
      const marks = markId ? await loadAnnotations(bookId) : [];
      const mark = marks.find((candidate) => candidate.id === markId && isPageMark(candidate));
      const reader = thread.messages[readerIndex];
      const remembered = job.pages.get(thread.id);
      const passagePage = thread.messages.slice(0, readerIndex).reverse().find((m) => m.readingHere?.page)?.readingHere?.page;
      const position = lastReadingPosition(bookId) ?? await getViewState(bookId);
      const page = annotationPage(mark as { position?: { pageIndex?: number } } | undefined) ?? (remembered?.stamp === reader.ts ? remembered.page : undefined)
        ?? passagePage ?? (position ? position.pageIndex + 1 : null);
      if (!current() || !page || !Number.isInteger(page) || page < 1) return;

      const raw = await callModel("distill", "plan", openDoubtPrompt(locale), openDoubtInput(thread, readerIndex),
        { signal: controller.signal, onProgress: () => {} }, { spend: { caller: "distill" } });
      const line = parseOpenDoubtLine(raw, locale);
      const latest = getThread(bookId, thread.id);
      if (!current() || !latest || await openDoubtRevision(latest) !== revision || !current() || line === undefined) return;

      const check: OpenDoubtCheck = { threadId: thread.id, revision, locale };
      if (line !== null) check.doubt = { bookId, threadId: thread.id, page, line, createdAt: Date.now() };
      await writeTextAtomic(openDoubtFile(bookId), JSON.stringify(check));
    } catch (error) {
      if (current()) throw error;
    } finally {
      clearTimeout(timeout);
      if (job.inFlight === controller) job.inFlight = undefined;
      if (!job.pending && job.generation !== generation && job.lastActivity !== null) {
        const delay = Math.max(0, job.lastActivity + OPEN_DOUBT_IDLE_MS - Date.now());
        schedule(bookId, job, job.left ? 0 : delay);
      }
    }
  }

  const stop = onThreadMessage(({ key, threadId, message }) => {
    const job = jobs.get(key);
    if (!job) return;
    if (message.role === "user" && !message.readingHere) {
      const position = lastReadingPosition(key);
      if (position) job.pages.set(threadId, { stamp: message.ts, page: position.pageIndex + 1 });
    }
    job.generation++;
    job.lastActivity = Date.now();
    job.inFlight?.abort();
    schedule(key, job, job.left ? 0 : OPEN_DOUBT_IDLE_MS);
  });

  return {
    setBook(bookId: string | null) {
      if (bookId === active) return;
      const previous = active;
      active = bookId;
      if (previous) {
        const job = jobs.get(previous)!;
        job.left = true;
        schedule(previous, job, 0);
      }
      if (bookId) {
        const job: BookJob = jobs.get(bookId) ?? { lastActivity: null, generation: 0, left: false, pages: new Map() };
        job.left = false;
        jobs.set(bookId, job);
        if (job.pending && job.lastActivity !== null) {
          const delay = Math.max(0, job.lastActivity + OPEN_DOUBT_IDLE_MS - Date.now());
          schedule(bookId, job, delay);
        }
      }
    },
    stop() {
      stop();
      for (const job of jobs.values()) {
        job.generation++;
        job.lastActivity = null;
        clearTimeout(job.pending);
        job.inFlight?.abort();
      }
      jobs.clear();
    },
  };
}
