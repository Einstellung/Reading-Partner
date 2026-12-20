// The device's one Harness (docs/soul/87, "存储与 Harness", "换代"): one
// SQLite database in AppData `durable/turns-<code>.sqlite`, the code being its
// creation time, the newest one in use. Every conversation of the device runs
// in it; `rp.conversations` maps thread keys to conversations.
//
// The database only grows. After a turn settles, once it is over
// `rotateAtBytes` and nothing is live, the Harness is closed, a new generation
// opened and the old one deleted. Conversations are rebuilt on next use; their
// context comes from the conversation files (extension.ts, beforeRequest), so
// the swap is invisible to the model. Past `forceRotateFactor` times the
// threshold, live work is aborted (background included) to let the swap happen.
//
// Opening does not resume: run recoverBeforeResume (recover.ts) next.

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai/models";
import {
  createRegistry,
  Harness,
  type Conversation,
  type ConversationId,
  type ConversationStreamOptions,
  type Extension,
  type HarnessInspection,
  type HarnessSettings,
  type Storage,
  type Task,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { SqliteStorage, type SqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite";
import { appData, type AppDataFs } from "../../platform/app/appdata";
import { durableSqliteSize, openDurableSqlite, removeDurableSqlite } from "../../platform/app/durable-sqlite";
import type { AgentTool } from "./contract";
import {
  ConversationsDoc,
  durableExtension,
  ThreadDoc,
  type DurableExtension,
  type HistoryReader,
  type RequestNotice,
  type ResponseRecorder,
  type ThreadOrigin,
  type TurnCheckpoint,
  type TurnInput,
  type TurnResult,
  type ChildResponseRecorder,
} from "./extension";
import { DeskCache, toolRegistration, type DeskResolver, type DurableTool } from "./tools";
import { ChildDesks, childExtension, type ChildExtension } from "./child";
import { createLandStep, type Lander } from "./turn";
import { onProgramTasks, programExtension } from "./program-task";

export const DURABLE_DIR = "durable";

// Where the pi-agent-core runtime kept its session JSONL (0.23.3 and before).
// Nothing reads it any more: the first start without that runtime deletes the
// directory, and a turn that build left unfinished in it is not resumed.
export const OLD_SESSIONS_DIR = "session";

export async function removeOldSessions(fs: Pick<AppDataFs, "exists" | "removeDir"> = appData): Promise<void> {
  if (await fs.exists(OLD_SESSIONS_DIR)) await fs.removeDir(OLD_SESSIONS_DIR);
}
export const ROTATE_AT_BYTES = 100 * 1024 * 1024;
export const FORCE_ROTATE_FACTOR = 1.5;

export interface DurableHost {
  open(path: string): Promise<SqliteDatabase>;
  /** Delete a closed database with its `-wal` and `-shm`. */
  remove(path: string): Promise<void>;
  /** Bytes of the database file and its WAL. */
  size(path: string): Promise<number>;
  /** File names in an AppData directory; empty when it does not exist. */
  list(dir: string): Promise<string[]>;
}

export function appDurableHost(): DurableHost {
  return {
    open: (path) => openDurableSqlite(path),
    remove: (path) => removeDurableSqlite(path),
    size: (path) => durableSqliteSize(path),
    list: async (dir) => ((await appData.exists(dir)) ? (await appData.readDir(dir)).map((entry) => entry.name) : []),
  };
}

export interface DurableOptions {
  host: DurableHost;
  models: Models;
  /** Every tool any desk can offer; the schema of each name comes from here. */
  catalog: readonly AgentTool[];
  /** Desk resolvers by place (today's openers). */
  resolvers: Readonly<Record<string, DeskResolver>>;
  /** Landing steps by place. */
  landers: Readonly<Record<string, Lander>>;
  readHistory: HistoryReader;
  recordResponse?: ResponseRecorder;
  /** Each request as it is prepared (extension.ts `requested`). */
  onRequest?: RequestNotice;
  /** A conversation's `rp.turn` landed and the conversation is free again; `startedAt` is the turn's. */
  onSettled?: (
    conversationId: ConversationId,
    origin: ThreadOrigin,
    result: TurnResult,
    startedAt: number,
    turn: string | undefined,
  ) => void;
  /** The system prompt's sections in order; `rp.desk` holds each turn's text for them. */
  sectionKeys: readonly string[];
  /** One provider message a child conversation got back (child.ts), for `recordModelCall`. */
  recordChildResponse?: ChildResponseRecorder;
  stream?: ConversationStreamOptions;
  dir?: string;
  rotateAtBytes?: number;
  forceRotateFactor?: number;
  now?: () => number;
  onReport?: (error: unknown) => void;
}

export interface DurableRuntime {
  /** The current generation's Harness; a swap replaces it, so read it at each use. */
  readonly harness: Harness;
  readonly storage: Storage;
  readonly path: string;
  readonly registrations: ReadonlyMap<string, ToolRegistration>;
  readonly desks: DeskCache;
  /** The tools of each running child conversation (child.ts). */
  readonly children: ChildDesks;
  /** Install (or replace) the extension a definition's children run with; it stays, since children replay. */
  installChild(name: string, tools: readonly AgentTool[]): ChildExtension;
  readonly turnTask: Task<TurnInput, TurnCheckpoint, TurnResult, object>;
  /**
   * Our extension; the host default selects only it, so an extension installed
   * for one run reaches no other conversation. A child or background
   * conversation selects it beside its own.
   */
  readonly extension: Extension;
  /** The system prompt's section keys, in order. */
  readonly sectionKeys: readonly string[];
  /** Install (or replace) an extension on the registry every generation shares. */
  install(extension: Extension): void;
  uninstall(extension: Extension): void;
  /** The refusal `beforeRequest` recorded for a conversation, taken once (docs/pitfall/516). */
  takeRefusal(conversationId: ConversationId): string | undefined;
  now(): number;
  forgetStubs(conversationId: ConversationId): void;
  registerSpokenLine: DurableExtension["registerSpokenLine"];
  /** The thread's conversation, created with its `rp.thread` on first use in this generation. */
  conversationFor(key: string, origin: ThreadOrigin, context: Context): Promise<Conversation>;
  /** Swap generations when the database is over the threshold; true when it did. */
  maybeRotate(context: Context): Promise<boolean>;
  close(context: Context): Promise<void>;
}

const GENERATION = /^turns-(\d+)\.sqlite$/;

function idle(inspection: HarnessInspection): boolean {
  return inspection.tasks.length === 0 && inspection.submissions.length === 0;
}

export async function openDurable(options: DurableOptions): Promise<DurableRuntime> {
  const dir = options.dir ?? DURABLE_DIR;
  const now = options.now ?? Date.now;
  const rotateAt = options.rotateAtBytes ?? ROTATE_AT_BYTES;
  const force = rotateAt * (options.forceRotateFactor ?? FORCE_ROTATE_FACTOR);
  const desks = new DeskCache(options.resolvers);
  const children = new ChildDesks();
  let self!: DurableRuntime;
  const registrations = new Map(options.catalog.map((tool) => [tool.name, toolRegistration(tool, desks, () => self)]));
  const refusals = new Map<ConversationId, string>();
  const childTools = new Map<string, ToolRegistration>();
  const conversations = new Map<string, Promise<Conversation>>();

  let harness!: Harness;
  let storage!: Storage;
  let path = "";
  let code = 0;

  const takeRefusal = (conversationId: ConversationId) => {
    const message = refusals.get(conversationId);
    refusals.delete(conversationId);
    return message;
  };

  const settledWith = async (conversationId: ConversationId, result: TurnResult, startedAt: number, turn: string | undefined) => {
    try {
      const origin = (await harness.snapshot(ThreadDoc, conversationId, BACKGROUND_CONTEXT))?.origin;
      if (origin) options.onSettled?.(conversationId, origin, result, startedAt, turn);
    } catch (error) {
      options.onReport?.(error);
    }
  };

  const { extension, turnTask, forgetStubs, registerSpokenLine } = durableExtension({
    sectionKeys: options.sectionKeys,
    readHistory: options.readHistory,
    ...(options.recordResponse ? { recordResponse: options.recordResponse } : {}),
    ...(options.onRequest ? { requested: options.onRequest } : {}),
    registrations,
    schemaOf: (name) => registrations.get(name) ?? childTools.get(name),
    ...(options.recordChildResponse ? { recordChildResponse: options.recordChildResponse } : {}),
    ...(options.onSettled
      ? {
          settled: (conversationId: ConversationId, result: TurnResult, startedAt: number, turn: string | undefined) =>
            void settledWith(conversationId, result, startedAt, turn),
        }
      : {}),
    land: createLandStep({
      landers: options.landers,
      storage: () => storage,
      takeRefusal: (conversationId) => takeRefusal(conversationId),
    }),
    refuse: (conversationId, message) => {
      refusals.set(conversationId, message);
      void harness
        .conversation(conversationId, BACKGROUND_CONTEXT)
        .then((conversation) => conversation?.abort(BACKGROUND_CONTEXT))
        .catch((error) => options.onReport?.(error));
    },
  });
  const registry = createRegistry();
  registry.install(extension);
  // Program tasks a domain registered (program-task.ts), on the registry before
  // the first generation resumes, so a task left mid-phase finds its definition.
  registry.install(programExtension());
  const offPrograms = onProgramTasks(() => registry.install(programExtension()));
  const installChild = (name: string, tools: readonly AgentTool[]): ChildExtension => {
    const child = childExtension(name, tools, children);
    for (const tool of child.tools) childTools.set(tool.name, tool);
    registry.install(child.extension);
    return child;
  };
  // A tool that runs a child declares the child's tools, so a child replayed
  // after a restart finds its extension installed before anything resumes.
  for (const tool of options.catalog as readonly DurableTool[]) {
    if (tool.childTools) installChild(tool.name, tool.childTools);
  }
  const settings: HarnessSettings = {
    extensions: [extension],
    retry: { enabled: false },
    compaction: { enabled: false },
    toolExecution: "sequential",
    // Stored with each partial commit, as before pi-durable 1.5: the half sentence a killed process leaves is what recovery lands.
    progress: { partialIntervalMs: 100, outputIntervalMs: 100, persistWithinMs: 0 },
    ...(options.stream ? { stream: options.stream } : {}),
  };

  const openGeneration = async (next: number) => {
    code = next;
    path = `${dir}/turns-${next}.sqlite`;
    const db = await options.host.open(path);
    try {
      storage = await SqliteStorage.open(db);
      harness = await Harness.open(
        storage,
        { models: options.models, registry, settings, ...(options.onReport ? { onReport: options.onReport } : {}) },
        BACKGROUND_CONTEXT,
      );
    } catch (error) {
      await db.close().catch(() => {});
      throw error;
    }
  };

  try {
    const codes = (await options.host.list(dir)).flatMap((name) => {
      const match = GENERATION.exec(name);
      return match ? [Number(match[1])] : [];
    });
    await openGeneration(codes.length > 0 ? Math.max(...codes) : now());
  } catch (error) {
    offPrograms();
    throw error;
  }

  const find = async (key: string, origin: ThreadOrigin, context: Context): Promise<Conversation> => {
    const id = (await harness.snapshot(ConversationsDoc, context))?.threads[key];
    if (id !== undefined) {
      const existing = await harness.conversation(id as ConversationId, context);
      if (existing) return existing;
    }
    return harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        init: async (tx, conversationId) => {
          (await tx.doc(ThreadDoc, conversationId)).origin = origin;
          (await tx.doc(ConversationsDoc)).threads[key] = conversationId;
        },
      },
      context,
    );
  };

  const rotateIfDue = async (context: Context): Promise<boolean> => {
    const bytes = await options.host.size(path);
    if (bytes <= rotateAt) return false;
    let inspection = await harness.inspect(context);
    if (!idle(inspection)) {
      if (bytes <= force) return false;
      const live = new Set<ConversationId>();
      for (const task of inspection.tasks) live.add(task.record.conversationId);
      for (const record of inspection.submissions) live.add(record.conversationId);
      await Promise.all(
        [...live].map(async (id) => (await harness.conversation(id, context))?.abort(context, { background: true })),
      );
      inspection = await harness.inspect(context);
      if (!idle(inspection)) return false;
    }
    const old = path;
    await harness.close(context);
    conversations.clear();
    desks.clear();
    children.clear();
    refusals.clear();
    await openGeneration(Math.max(now(), code + 1));
    harness.resume();
    await options.host.remove(old);
    return true;
  };

  let rotating: Promise<boolean> = Promise.resolve(false);

  self = {
    get harness() {
      return harness;
    },
    get storage() {
      return storage;
    },
    get path() {
      return path;
    },
    registrations,
    desks,
    children,
    installChild,
    turnTask,
    extension,
    sectionKeys: options.sectionKeys,
    install: (added) => registry.install(added),
    uninstall: (removed) => registry.uninstall(removed),
    takeRefusal,
    now,
    forgetStubs,
    registerSpokenLine,
    conversationFor(key, origin, context) {
      let pending = conversations.get(key);
      if (!pending) {
        pending = find(key, origin, context);
        conversations.set(key, pending);
        pending.catch(() => conversations.delete(key));
      }
      return pending;
    },
    maybeRotate(context) {
      const next = rotating.then(
        () => rotateIfDue(context),
        () => rotateIfDue(context),
      );
      rotating = next;
      return next;
    },
    close: (context) => {
      offPrograms();
      return harness.close(context);
    },
  };
  return self;
}
