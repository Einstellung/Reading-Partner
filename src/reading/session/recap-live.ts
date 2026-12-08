import { callModel } from "../../ai/model-call";
import { getLocale, type Locale } from "../../i18n/locale";
import { readTextOrNull, writeTextAtomic } from "../../platform/app/atomic-fs";
import { getThread, loadThreads, onThreadMessage } from "../../platform/app/threads";
import { readingTurns } from "../turn/live-turns";
import {
  RECAP_IDLE_MS,
  parseRecapCheck,
  parseRecapTopic,
  recapDue,
  recapFile,
  recapInput,
  recapPrompt,
  recapRevision,
  recentDiscussion,
  validRecap,
  type Recap,
  type RecapCheck,
} from "./recap";

const BUSY_RECHECK_MS = 5_000;
const CALL_TIMEOUT_MS = 60_000;

async function readCheck(bookId: string): Promise<RecapCheck | null> {
  try {
    const raw = await readTextOrNull(recapFile(bookId));
    return raw === null ? null : parseRecapCheck(JSON.parse(raw));
  } catch {
    // The recap is rebuildable from the discussion.
    return null;
  }
}

export async function readRecap(bookId: string, locale: Locale): Promise<Recap | null> {
  const check = await readCheck(bookId);
  if (!check?.recap || check.locale !== locale) return null;
  await loadThreads(bookId);
  const thread = getThread(bookId, check.threadId);
  return validRecap(check, bookId, locale, thread ? await recapRevision(thread) : null, Date.now());
}

interface BookJob {
  lastActivity: number | null;
  generation: number;
  left: boolean;
  pending?: ReturnType<typeof setTimeout>;
  inFlight?: AbortController;
}

/** The shell reports reader transitions. A home read never enters this queue. */
export function startRecapJobs() {
  const jobs = new Map<string, BookJob>();
  let active: string | null = null;

  function schedule(bookId: string, job: BookJob, delay: number): void {
    clearTimeout(job.pending);
    job.pending = setTimeout(() => {
      job.pending = undefined;
      void run(bookId, job).catch((error: unknown) => console.warn("recap check failed", error));
    }, delay);
  }

  async function run(bookId: string, job: BookJob): Promise<void> {
    const now = Date.now();
    if (job.inFlight || !recapDue({ enabled: true, left: job.left, lastActivity: job.lastActivity, now })) return;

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
      const revision = await recapRevision(thread);
      if (!current() || (previous?.threadId === thread.id && previous.revision === revision && previous.locale === locale)) return;

      const raw = await callModel("distill", "plan", recapPrompt(locale), recapInput(thread, readerIndex),
        { signal: controller.signal, onProgress: () => {} }, { spend: { caller: "distill" } });
      const topic = parseRecapTopic(raw, locale);
      const latest = getThread(bookId, thread.id);
      if (!current() || !latest || await recapRevision(latest) !== revision || !current() || topic === undefined) return;

      const check: RecapCheck = { threadId: thread.id, revision, locale };
      if (topic !== null) check.recap = { bookId, threadId: thread.id, topic, createdAt: Date.now() };
      await writeTextAtomic(recapFile(bookId), JSON.stringify(check));
    } catch (error) {
      if (current()) throw error;
    } finally {
      clearTimeout(timeout);
      if (job.inFlight === controller) job.inFlight = undefined;
      if (!job.pending && job.generation !== generation && job.lastActivity !== null) {
        const delay = Math.max(0, job.lastActivity + RECAP_IDLE_MS - Date.now());
        schedule(bookId, job, job.left ? 0 : delay);
      }
    }
  }

  const stop = onThreadMessage(({ key }) => {
    const job = jobs.get(key);
    if (!job) return;
    job.generation++;
    job.lastActivity = Date.now();
    job.inFlight?.abort();
    schedule(key, job, job.left ? 0 : RECAP_IDLE_MS);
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
        const job: BookJob = jobs.get(bookId) ?? { lastActivity: null, generation: 0, left: false };
        job.left = false;
        jobs.set(bookId, job);
        if (job.pending && job.lastActivity !== null) {
          const delay = Math.max(0, job.lastActivity + RECAP_IDLE_MS - Date.now());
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
