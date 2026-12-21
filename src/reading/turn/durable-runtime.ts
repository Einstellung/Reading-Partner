// The device's durable runtime as the app opens it (docs/soul/87): the
// place-generic runtime (legion/durable/device.ts) with the book's place, and
// whatever other places the shell hands in (the door, …). At start it opens,
// sorts out what the last process left running, puts the steers that sorting
// withdrew into their thread files, then resumes.
//
// `onTurnSettled` says when a conversation's `rp.turn` has landed and the
// conversation is free again. Input meant for a busy conversation waits for it
// rather than being queued in pi-durable as a follow-up.

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai/models";
import { SessionFailed } from "@earendil-works/pi-durable";
import type { AgentTool } from "../../legion/durable/contract";
import type { TurnLogSink } from "../../legion/durable/turn-log-sink";
import { provideBackgroundHost } from "../../legion/durable/background";
import {
  deviceBackgroundHost,
  fileWithdrawnSteers,
  openDeviceDurable,
  type DeviceDurable,
  type PlaceFactory,
} from "../../legion/durable/device";
import type { DurableHost, DurableRuntime } from "../../legion/durable/harness";
import type { Recovered } from "../../legion/durable/recover";
import { appendMessage, flushThreads, getThread, loadThreads } from "../../platform/app/threads";
import { loadSettings } from "../../platform/app/settings";
import { deliveryOpener } from "../../soul/delivery";
import {
  AssembledTurns,
  bookPlace,
  storeBookThreads,
  type BookLandingDeps,
  type BookOrigin,
  type BookThreads,
} from "./durable-book";
import { boxUnseenTurn } from "./turn-box";

export { TURN_SECTION, type SettledEvent } from "../../legion/durable/device";

export interface ReadingDurableOptions {
  catalog: readonly AgentTool[];
  host?: DurableHost;
  models?: Models;
  threads?: BookThreads;
  /** Whether the reader is looking at a book thread; the reading session sets it. */
  watching?: (origin: BookOrigin) => boolean;
  card?: BookLandingDeps["card"];
  openDesk?: (origin: BookOrigin, context: Context) => Promise<readonly AgentTool[]>;
  /** The places beside the book's, by place name. */
  places?: Readonly<Record<string, PlaceFactory>>;
  dir?: string;
  rotateAtBytes?: number;
  now?: () => number;
  onReport?: (error: unknown) => void;
  /** Where the turn log's lines go (legion/durable/turn-log-sink.ts); the app's file unless said. */
  log?: TurnLogSink;
}

export interface ReadingDurable extends DeviceDurable {
  /** The book turns assembled in this process (durable-book.ts). */
  assembled: AssembledTurns;
}

export const appThreads = storeBookThreads({ load: loadThreads, get: getThread, append: appendMessage, flush: flushThreads });

async function openBookDesk(origin: BookOrigin): Promise<readonly AgentTool[]> {
  const open = deliveryOpener("book");
  if (!open) throw new Error("no delivery opener registered for books");
  const delivery = await open({ origin, settings: await loadSettings(), bell: "" });
  return delivery?.turn.tools ?? [];
}

/** The steers a recovery withdrew from book threads go into their thread files at the moment they were said. */
export async function landWithdrawnSteers(
  runtime: DurableRuntime,
  recovered: readonly Recovered[],
  threads: BookThreads,
  now: () => number,
  context: Context,
): Promise<void> {
  const book = bookPlace(new AssembledTurns(), { watching: () => false, card: async () => {}, openDesk: async () => [] });
  const place = book({ threads, describe: (name) => ({ label: name }), now });
  await fileWithdrawnSteers(runtime, recovered, new Map([["book", place]]), threads, now, context);
}

export async function openReadingDurable(options: ReadingDurableOptions): Promise<ReadingDurable> {
  const assembled = new AssembledTurns();
  const book = bookPlace(assembled, {
    watching: (origin) => options.watching?.(origin) ?? false,
    card:
      options.card ??
      ((origin, ts, text) =>
        boxUnseenTurn({
          threadId: origin.threadId,
          ts,
          bookId: origin.bookId,
          ...(origin.annotationId ? { annotationId: origin.annotationId } : {}),
          ...(origin.page !== undefined ? { page: origin.page } : {}),
          outcome: { kind: "answer", text },
        })),
    openDesk: options.openDesk ?? openBookDesk,
  });
  const device = await openDeviceDurable({
    catalog: options.catalog,
    places: { ...options.places, book },
    threads: options.threads ?? appThreads,
    ...(options.host ? { host: options.host } : {}),
    ...(options.models ? { models: options.models } : {}),
    ...(options.dir ? { dir: options.dir } : {}),
    ...(options.rotateAtBytes ? { rotateAtBytes: options.rotateAtBytes } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.onReport ? { onReport: options.onReport } : {}),
    ...(options.log ? { log: options.log } : {}),
  });
  return { ...device, assembled };
}

const watchingProbes = new Set<(origin: BookOrigin) => boolean>();

/**
 * A surface that shows book threads (the reading session, the phone lesson)
 * says how to tell whether the reader is looking at one; the returned function
 * takes it back.
 */
export function setBookWatching(probe: (origin: BookOrigin) => boolean): () => void {
  watchingProbes.add(probe);
  return () => watchingProbes.delete(probe);
}

type DurableLauncher = {
  catalog: () => readonly AgentTool[];
  places: () => Readonly<Record<string, PlaceFactory>>;
};

export interface ReadingDurableSlot {
  start(
    catalog: () => readonly AgentTool[],
    places?: () => Readonly<Record<string, PlaceFactory>>,
  ): Promise<ReadingDurable>;
  get(): Promise<ReadingDurable> | undefined;
}

function runtimeStartError(error: unknown): Error {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : String(error);
  const detail = raw.trim();
  const message = detail ? `the turn runtime could not start (${detail})` : "the turn runtime could not start";
  return Object.assign(new Error(message), { cause: error });
}

/**
 * Whether a runtime report says the Harness's Session failed. pi-durable fails
 * the whole Session on a storage error in its own commits ("close and reopen
 * it"): every later call throws `SessionFailed`, so the runtime is dead until a
 * new one is opened. The Harness reports it once as `{ kind: "storage_failed" }`.
 */
export function sessionFailed(report: unknown): boolean {
  if (report instanceof SessionFailed) return true;
  if (typeof report !== "object" || report === null) return false;
  const { kind, error } = report as { kind?: unknown; error?: unknown };
  return kind === "storage_failed" || error instanceof SessionFailed;
}

export function createReadingDurableSlot(
  open: (options: ReadingDurableOptions) => Promise<ReadingDurable> = openReadingDurable,
): ReadingDurableSlot {
  let started: Promise<ReadingDurable> | undefined;
  let launcher: DurableLauncher | undefined;

  const launch = (
    catalog: () => readonly AgentTool[],
    places: () => Readonly<Record<string, PlaceFactory>>,
  ): Promise<ReadingDurable> => {
    let dead = false;
    // A runtime whose Session failed is let go: the next `get()` opens a new
    // one, and the old one is closed so its connection goes too. Turns already
    // on it fail with `SessionFailed` and offer Retry, which lands on the new one.
    const bury = (durable: ReadingDurable) => void durable.runtime.close(BACKGROUND_CONTEXT).catch(() => {});
    const pending: Promise<ReadingDurable> = Promise.resolve()
      .then(() =>
        open({
          catalog: catalog(),
          places: places(),
          watching: (origin) => [...watchingProbes].some((probe) => probe(origin)),
          onReport: (report) => {
            console.warn("durable runtime", report);
            if (dead || !sessionFailed(report)) return;
            dead = true;
            if (started === pending) started = undefined;
            void pending.then(bury, () => {});
          },
        }),
      )
      .then((durable) => {
        if (dead) throw new Error("its storage failed while it was opening");
        return durable;
      })
      .catch((error: unknown) => {
        if (started === pending) started = undefined;
        throw runtimeStartError(error);
      });
    started = pending;
    return pending;
  };

  return {
    start(catalog, places = () => ({})) {
      launcher = { catalog, places };
      return started ?? launch(catalog, places);
    },
    get() {
      if (started) return started;
      if (launcher) return launch(launcher.catalog, launcher.places);
      return undefined;
    },
  };
}

const defaultSlot = createReadingDurableSlot();

/**
 * Open the device's durable runtime once, at app start, with the places the
 * shell hands in beside the book's. Failures are logged and wrapped; later calls
 * to `readingDurable()` retry automatically, as they do once a storage failure
 * has failed the open runtime's Session.
 */
export function startReadingDurable(
  catalog: () => readonly AgentTool[],
  places: () => Readonly<Record<string, PlaceFactory>> = () => ({}),
): Promise<ReadingDurable> {
  // Background passes (distillation, lesson prep, link take) run on this runtime too.
  provideBackgroundHost(() => defaultSlot.get()?.then(deviceBackgroundHost));
  return defaultSlot.start(catalog, places);
}

/**
 * The runtime once started, or undefined before startReadingDurable ran. A
 * failed open, or a runtime whose Session failed since, is opened again here.
 */
export function readingDurable(): Promise<ReadingDurable> | undefined {
  return defaultSlot.get();
}
