// AI-pen conversation threads, one file per document: threads-<bookId>.json,
// keyed by the book's content hash (library.ts).
// This is the seed of the "conversation stream" tier (docs/01 §3, first layer);
// the format is intentionally small but the field names are the durable ones.
// Writes go through the shared debounced writer (debounced-writer.ts): they
// coalesce, they are flushed on the way out of the app, and failures are
// surfaced (pitfall 09).
//
// The one rule this store exists to keep: a write never replaces a file this
// process has not read. Every write re-reads the file it is about to replace
// and merges what it holds onto what is there, so no path — not one that starts
// from an empty map, not one that runs while the cache is being refreshed — can
// turn a conversation history into a one-thread file. What that looked like
// when it was possible is in tests/threads-store.test.ts, and why it is written
// down at all is in docs/13.
//
// Inside a thread both hold, "merges" means one message at a time, under the
// sync merge's identity for a message (platform/sync/merge/messages.ts): what
// this process changed and has not written yet is its own, and everything else
// the file has is the file's. Writing the cached thread whole is how another
// device's messages, pulled while this book had a write on its way — which
// during a streamed reply is always — were erased and then synced away as a
// deletion (pitfall 712).
//
// The second rule follows from the first, because every write now spans two
// awaits with the user still typing across them: nothing computed before an
// await is ever assigned back over the cache afterwards. What comes back is
// added to the live entry, key by key, and only where the entry has no opinion
// (addMissing); whether the file it came from is still the file being compared
// against is decided by Entry.gen. Snapshot-then-assign is how a conversation
// created during a write disappeared out from under the button that opened it.
//
// Everything the store reaches outside itself is passed in (same shape as
// annotations.ts and settings.ts), so a test can run the real store against an
// in-memory file on a fake clock instead of rewriting the module registry for
// every other test sharing the worker (pitfall 119).

import {
  quarantineFile,
  readTextOrNull,
  writeTextAtomic,
  type CorruptFileReport,
} from "./atomic-fs";
import {
  createDebouncedWriter,
  type DebouncedWriter,
  type WriterTimer,
} from "./debounced-writer";
import { reportStoreError } from "./store-errors";
import { markVoiceCorrection } from "./voice-correction";

// A durable message part (the persisted projection of the UI's ChatPart, in
// src/ui/components/chat/chatParts.ts). Only durable parts reach disk: text, a
// card whose kind is worth keeping (the confirm card), and the settled tool
// trace. The card payload is kept opaque here so persistence does not depend on
// the domain that drew it; the UI casts it back to its payload type on
// rehydrate.
export type PersistedCardPayload = { kind: string } & Record<string, unknown>;

// One settled call in a stored trace. Only what the reader is shown is kept:
// a running row belongs to a turn that is over, and is dropped on the way to
// disk. The receipt rides along unread for now — the part that draws it comes
// next — so a reopened thread still knows what the turn wrote.
export interface PersistedToolStatus {
  name: string;
  label: string;
  state: "done" | "error";
  receipt?: { label: string; summary: string; link?: Record<string, unknown> };
  error?: string;
  // The call was not shown to the reader (ai/turn-view/tool-status.ts). Kept on disk all
  // the same: the file is the record of what the turn did, not of what was on
  // screen. Absent on every message written before the flag existed.
  quiet?: true;
}

export type PersistedPart =
  | { type: "text"; text: string }
  | { type: "card"; id: string; card: PersistedCardPayload }
  | { type: "trace"; tools: PersistedToolStatus[] };

// A message's own id, minted when it is appended. `t-` for turn: observation
// ids are `m-<hex>` and the two travel together in an observation's `messages:`
// frontmatter and in its body, so the prefixes have to be tellable apart at a
// glance and by a regex. 16 hex characters off crypto.randomUUID(), the same
// 64-bit shape the observation ids are moving to.
//
// Not a UUID: this string is written into prose and into a frontmatter list the
// reader reads, and 36 characters per anchor buys nothing over 64 bits here.
export function newThreadMessageId(): string {
  return `t-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export interface ThreadMessage {
  // Optional because every message written before this existed has none, and
  // nothing invents one on read: an id minted at read time would differ per
  // device and per load, and an observation anchored on it would point at a
  // string that never comes back. A backfill is a migration of its own; until
  // it runs, a message with no id is anchored by "<threadId>:<ts>" alone
  // (memory/observations/anchors.ts).
  //
  // An id survives a build that has never heard of it, which is the whole
  // reason it can be added at all: nothing below rebuilds a message object from
  // known fields, so an unrecognised key rides through load, append, patch and
  // write untouched (tests/threads-store.test.ts holds that property down —
  // it is not a type, and a `messages.map(...)` in a write path would end it).
  //
  // It does not survive everything. This file merges one message at a time
  // (platform/sync/merge/messages.ts), and the id is the message's identity
  // there, "<threadId>:<ts>:<role>" standing in when it has none. Two devices
  // that both edited one message still get one whole version of it, and a
  // thread whose messages cannot be keyed one to one is still settled whole.
  // Either can hand back a surviving message without the id one side gave it,
  // which is why an anchor carries the thread-and-stamp pair beside the id. A
  // backfill that adds ids to old messages changes their identity: it has to
  // mint the same id on every device, or both versions of the message stay.
  id?: string;
  role: "user" | "ai";
  text: string;
  ts: number;
  // A settled spoken line can land after a typed line that began later.
  voice?: true;
  // A row inserted while another turn is in progress keeps its timestamp
  // position when that turn's earlier rows are eventually written.
  insertByTime?: true;
  // Filenames of attached images under images/threads/<threadId>/, e.g.
  // "1720000000000-0.png". Kept out of the thread JSON body so the file stays
  // small (same reasoning as image annotations: base64 inline bloats the JSON); the base64 is read
  // back on demand for display and for resending to the model.
  images?: string[];
  // The durable message-parts structure. Absent on plain text turns and on files
  // written before parts existed — a reader then falls back to `text` alone, so
  // old { role, text, ts } messages keep loading unchanged.
  parts?: PersistedPart[];
  // What this line of the soul's is an answer to, when it is not an answer to
  // the reader: a run they delegated, come back (docs/72). Absent on every
  // ordinary message — only a delivery carries one, and it is what the work
  // order on the row is found by.
  origin?: MessageOrigin;
  // The passage the reader brought in from the page when they entered the
  // lesson (reading/session/reading-here.ts). On a reader's line only; the row
  // draws it in place of `text`, which carries it for the model.
  readingHere?: ReadingHere;
}

/** A passage brought in from the page (reading/session/reading-here.ts). */
export interface ReadingHere {
  // The paragraph, whitespace-folded and capped: what the model is given and
  // what a tap on the row looks for on the page.
  quote: string;
  // 1-based page index, the one a jump goes to. Null when there was none.
  page: number | null;
  // The page as the top bar prints it, else the index.
  label: string | null;
  // The chapter the passage sits in, as the book names it.
  chapter: string | null;
  // Where this is, for telling a second press at the same place from one after
  // reading on.
  key: string;
}

/** The run a delivered reply came back from (soul/bell.ts). */
export interface MessageOrigin {
  runId: string;
}

// Where a chat-span aside was pulled out of: the parent AI message, and the
// words the reader selected in it.
//
// The TEXT, never a character offset. linkifyCitations rewrites a message's
// source before react-markdown parses it, so a DOM offset taken off the rendered
// reply does not index `message.text` and would point at the wrong words — or
// past the end of a shorter one — on the next read.
export interface AsideAnchor {
  // The ts of the parent message the span came from, which is how the parent's
  // history is cut for the aside's turn (reading/aside.ts).
  messageTs: number;
  // The selection, verbatim.
  text: string;
}

export interface Thread {
  id: string;
  // The AI-pen mark this thread is anchored on. Empty string for the one
  // book-level thread (docs/03: the top-bar AI button, no selection), which is
  // marked by `book` instead, and for an aside pulled out of a chat message.
  annotationId: string;
  // The single persistent per-book thread reached from the top-bar AI button.
  // Absent (undefined) on ordinary mark-anchored threads, and never set on an
  // aside — the top-bar button finds the lesson by this field, and an aside
  // carrying it would be what the button reopens.
  book?: boolean;
  // The thread this aside branched off (docs/03). Present only on asides, which
  // are one level deep: an aside never gets one of its own. Absent on every
  // thread written before asides existed, and a sync pull from an older device
  // carries records without it — the same additive discipline as `focusChapter`.
  parentThreadId?: string;
  // The span a chat-span aside was opened on. Absent on a mark-anchored aside,
  // whose anchor is the annotation, exactly as on an ordinary mark thread.
  asideAnchor?: AsideAnchor;
  // The book id (content hash) this thread belongs to. Kept for readability of
  // the on-disk file; the store keys off the filename, not this field.
  path: string;
  createdAt: number;
  messages: ThreadMessage[];
  // The chapter this conversation is parked on (docs/09), by the number printed
  // in the book. Absent on every thread that has none, which is most of them and
  // all of the ones written before this existed — a sync pull from an older
  // device carries records without it and nothing here may mind.
  //
  // Only the book-level thread ever gets one. A marked passage's conversation
  // can be asked to teach chapter 3 and will, but it stays a conversation about
  // the mark, so nothing is written down.
  focusChapter?: number;
  // The topic this conversation is filed under (docs/21, docs/61), where the
  // file keeps one topic per thread rather than one per file — which today is
  // the info briefings alone, whose file key is a date and not a book. Written
  // when the reader confirms the AI's proposal, and absent until then: an info
  // conversation with none belongs to the Brief topic, which is where all of
  // them were. A reading thread never carries it — the book's topic is the
  // topic — and neither does a record written before this existed, the same
  // additive discipline as `focusChapter` and `parentThreadId`.
  topicId?: string;
}

type ThreadMap = Record<string, Thread>;

// The three doors into a conversation (docs/03), derived rather than stored.
// `annotationId === ""` and `book === true` were one binary between them and
// cannot say which of three a record is, so every reader of that binary asks
// this instead — an aside must never be taken for the lesson.
export type ThreadKind = "book" | "mark" | "aside";

// The parent link is read first, and both halves of it count: an aside must
// answer "aside" even when the field the store keys off has been lost, because
// the alternative answer for one with no mark is "book".
export function threadKind(
  t: Pick<Thread, "annotationId" | "book" | "parentThreadId" | "asideAnchor">,
): ThreadKind {
  if (t.parentThreadId || t.asideAnchor) return "aside";
  if (t.book) return "book";
  return t.annotationId === "" ? "book" : "mark";
}

const SAVE_DEBOUNCE = 500;

// What a store key is called on disk, and the way back. One rule, because the
// two halves are read apart — the store writes the file, the walk over every
// conversation (src/conversations) reads the name back into a key — and a
// wrapper spelled in two places is a file one of them cannot open.
//
// A key is wrapped in "threads-" unless it begins with a prefix of its own,
// which is substituted for the wrapper: the door's day is keyed "door-<date>"
// and filed as "conversation-<date>.json", because the file says what it holds
// and not which store happens to hold it. The pairs are written here rather
// than taken off the catalogue (src/palace) because platform/app imports
// nothing; tests/palace/derived.test.ts holds them against the rows.
const THREADS_PREFIX = "threads-";
const OWN_PREFIXES: readonly (readonly [key: string, file: string])[] = [["door-", "conversation-"]];
const SUFFIX = ".json";

/** The file a store key names. */
export function threadFileName(key: string): string {
  for (const [keyPrefix, filePrefix] of OWN_PREFIXES) {
    if (key.startsWith(keyPrefix)) return `${filePrefix}${key.slice(keyPrefix.length)}${SUFFIX}`;
  }
  return `${THREADS_PREFIX}${key}${SUFFIX}`;
}

/**
 * The store key a file name holds, or null for a name that is no conversation
 * file. The exact inverse of threadFileName: a key that has a prefix of its own
 * is not also readable through the wrapper, so no name resolves to a key that
 * would be written back to a different file.
 */
export function threadFileKey(name: string): string | null {
  if (!name.endsWith(SUFFIX)) return null;
  for (const [keyPrefix, filePrefix] of OWN_PREFIXES) {
    if (name.startsWith(filePrefix)) {
      const rest = name.slice(filePrefix.length, -SUFFIX.length);
      return rest === "" ? null : `${keyPrefix}${rest}`;
    }
  }
  if (!name.startsWith(THREADS_PREFIX)) return null;
  const key = name.slice(THREADS_PREFIX.length, -SUFFIX.length);
  if (key === "") return null;
  return OWN_PREFIXES.some(([keyPrefix]) => key.startsWith(keyPrefix)) ? null : key;
}

export interface ThreadIo {
  // The file's text, or null when there is none. A read that fails for any
  // other reason throws, so the caller — and the writer — can tell the
  // difference between "no file yet" and "could not be read".
  read: (file: string) => Promise<string | null>;
  write: (file: string, contents: string) => Promise<void>;
  // Move a file whose bytes will not parse aside, answering with its new name.
  // Required rather than optional: without it the writer's only honest choice is
  // to refuse, and refusing is permanent — every message of the session after
  // the file went bad is dropped on the floor. atomic-fs's rule, applied here:
  // the fallback is never destructive because the bad bytes are kept first.
  quarantine: (file: string) => Promise<string | null>;
  onError?: (e: unknown) => void;
  // A file whose bytes were moved aside. Reported apart from onError because it
  // is a different sentence: the write did land, and what the user lost is the
  // history that was in the file, not the message they just sent.
  onCorrupt?: (report: CorruptFileReport) => void;
  timer?: WriterTimer;
  exit?: (onExit: () => void) => void;
  // A message was appended to a thread under this key, here or by a sync pull
  // the store took in (load's `pulled`, and the merge every write makes) — or,
  // with `update`, a message the thread already held was replaced by the file's
  // version of it. Called synchronously, with the message as it was stored —
  // the id included, which is what tells a listener its own append apart from
  // someone else's.
  onAppend?: (append: ThreadAppend) => void;
}

/** One appended message, as the channel below reports it. */
export interface ThreadAppend {
  // The store key the thread's file is under: a book id, or a day for the
  // door's conversation (threadFileName).
  key: string;
  threadId: string;
  message: ThreadMessage;
  // Not a new message: the file's version of one the thread already held
  // replaced it — another device's reply, pulled while it was still being
  // written and pulled again longer. Its identity (the id, else the stamp and
  // role) is the one already on screen, and a view swaps that row for this
  // one. Absent on every append.
  update?: true;
}

// What the store holds for one file.
interface Entry {
  threads: ThreadMap;
  // The deletions this process owes the file. The merge adds back anything on
  // disk that is not in `threads`, so a thread deleted here has to be named or
  // it comes straight back. Never emptied: it is also what stops a read issued
  // before a delete and answered after it from resurrecting the thread, and a
  // set of ids the user deleted in one session costs nothing to keep.
  removed: Set<string>;
  // The same debt one message at a time, inside threads the entry still holds:
  // every message this process patched or took out, by thread and message key,
  // with the gen of the change. Each outranks the file — its version of the
  // message, or for one taken out the file's copy of it — until a write that
  // carries the change lands, and is forgotten then. An appended message is not
  // named: it is new, so no file holds another version of it.
  owed: Map<string, Map<string, number>>;
  // Whether this entry has ever been reconciled with the file — set by a load
  // and by every write that merged the file in. Only a reconciled entry may be
  // written without reading first, which is what the way out of the app does.
  reconciled: boolean;
  // Bumped by every change to this entry and twice by every write — once when
  // it starts and once when it is over, however it ended. An operation that
  // reads the file takes this number before its first await and compares it
  // after: an unchanged number is the only proof that what came back still
  // describes the entry it is about to be applied to. One bump is not enough,
  // because a read can outlive the whole write and land where `writing` and
  // `isPending` have both gone quiet again.
  gen: number;
}

// What an aside is created with. An object rather than a fourth positional
// boolean beside `annotationId` and `book`: which of these a caller means is not
// readable from its position, and the two flavours differ by which of them is
// filled in.
export interface AsideInit {
  // The thread this aside branches off. Required — an aside with no parent is
  // the orphan case, and nothing may create one deliberately.
  parentThreadId: string;
  // The AI-pen mark this aside was drawn on, for one opened from the page.
  // Omitted for one pulled out of a chat message, which has no mark at all.
  annotationId?: string;
  // The span, for a chat-span aside. Omitted for a mark-anchored one.
  asideAnchor?: AsideAnchor;
}

export interface ThreadStore {
  load: (bookId: string) => Promise<ThreadMap>;
  peek: (bookId: string) => Promise<Thread[]>;
  drop: (bookId: string) => void;
  get: (bookId: string, threadId: string) => Thread | undefined;
  list: (bookId: string) => Thread[];
  getBook: (bookId: string) => Thread | undefined;
  asides: (bookId: string, threadId: string) => Thread[];
  orphanAsides: (bookId: string) => Thread[];
  create: (bookId: string, annotationId: string, threadId: string) => Thread;
  createBook: (bookId: string, threadId: string) => Thread;
  createAside: (bookId: string, threadId: string, init: AsideInit) => Thread;
  adopt: (bookId: string, threads: readonly Thread[]) => void;
  remove: (bookId: string, threadId: string) => boolean;
  removeTree: (bookId: string, threadId: string) => string[];
  append: (bookId: string, threadId: string, message: ThreadMessage) => Thread | undefined;
  patch: (bookId: string, threadId: string, stamp: number | string, patch: Partial<ThreadMessage>) => void;
  correctDictation: (bookId: string, threadId: string, id: string, before: string, after: string) => void;
  removeMessage: (bookId: string, threadId: string, ts: number) => void;
  setFocusChapter: (bookId: string, threadId: string, chapter: number | null) => void;
  setTopic: (bookId: string, threadId: string, topicId: string | null) => void;
  flush: () => Promise<void>;
}

// A message's identity within its thread, as the sync merge reads it: its id,
// else the thread, stamp and role. platform/sync/merge/messages.ts's messageKey,
// spelled again because this directory imports nothing;
// tests/platform/app/threads-busy-pull.test.ts holds the two together.
function messageKey(threadId: string, message: ThreadMessage): string {
  return typeof message.id === "string" && message.id !== ""
    ? message.id
    : `${threadId}:${message.ts}:${message.role}`;
}

// The order the sync merge puts a merged thread in (messages.ts
// compareMessages): stamp, then a user turn before the reply appended in the
// same millisecond, then key.
function compareMessages(threadId: string): (a: ThreadMessage, b: ThreadMessage) => number {
  const rank = (role: string): number => (role === "user" ? 0 : role === "ai" ? 1 : 2);
  return (a, b) => {
    const ta = typeof a.ts === "number" ? a.ts : Number.POSITIVE_INFINITY;
    const tb = typeof b.ts === "number" ? b.ts : Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta < tb ? -1 : 1;
    const r = rank(a.role) - rank(b.role);
    if (r !== 0) return r;
    const ka = messageKey(threadId, a);
    const kb = messageKey(threadId, b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };
}

// Key order and absent keys left out: a message read back off the file is the
// same message as the object it was written from.
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object)
    .filter((k) => object[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(object[k])}`).join(",")}}`;
}

function sameMessage(a: ThreadMessage, b: ThreadMessage): boolean {
  return a === b || canonical(a) === canonical(b);
}

// A thread's messages by key. Null when the list is not one, or when two
// messages share a key: the thread is then not merged message by message, the
// same refusal as messages.ts makes.
function byKey(
  threadId: string,
  messages: readonly ThreadMessage[] | undefined,
): Map<string, ThreadMessage> | null {
  if (!Array.isArray(messages)) return null;
  const out = new Map<string, ThreadMessage>();
  for (const message of messages) {
    const key = messageKey(threadId, message);
    if (out.has(key)) return null;
    out.set(key, message);
  }
  return out;
}

/**
 * One thread's messages as this process holds them with the file's merged in,
 * or null when that changes nothing. A message named in `owed` is this
 * process's — its version, or its absence. Every other message the file has is
 * the file's: added where the thread lacks it, put over the held copy where the
 * two differ. Nothing the file lacks is taken out: a deletion cannot be told
 * from a message the file has not been given yet without a base, which only the
 * sync merge has.
 */
function mergeMessages(
  threadId: string,
  held: readonly ThreadMessage[],
  file: readonly ThreadMessage[] | undefined,
  owed: ReadonlyMap<string, number> | undefined,
): ThreadMessage[] | null {
  const mine = byKey(threadId, held);
  const theirs = byKey(threadId, file);
  if (mine === null || theirs === null) return null;
  let changed = false;
  const out = held.map((message) => {
    const key = messageKey(threadId, message);
    const other = theirs.get(key);
    if (other === undefined || owed?.has(key) || sameMessage(message, other)) return message;
    changed = true;
    return other;
  });
  let added = false;
  for (const [key, message] of theirs) {
    if (mine.has(key) || owed?.has(key)) continue;
    out.push(message);
    added = true;
  }
  if (added) out.sort(compareMessages(threadId));
  return changed || added ? out : null;
}

// What the held threads said before a merge, message by message, so that what
// the merge changed in them can be announced. A thread that was not held is one
// no view can be showing — a view loads before it draws — so only these count.
type HeldMessages = Map<string, Map<string, ThreadMessage>>;

function heldMessages(threads: ThreadMap): HeldMessages {
  const out: HeldMessages = new Map();
  for (const [id, thread] of Object.entries(threads)) {
    out.set(id, new Map(thread.messages.map((m) => [messageKey(id, m), m])));
  }
  return out;
}

function parseThreads(text: string): ThreadMap {
  const parsed = JSON.parse(text) as { threads?: ThreadMap };
  return parsed.threads ?? {};
}

export function createThreadStore(io: ThreadIo): ThreadStore {
  const cache = new Map<string, Entry>();

  function entryFor(key: string): Entry {
    const held = cache.get(key);
    if (held) return held;
    const fresh: Entry = { threads: {}, removed: new Set(), owed: new Map(), reconciled: false, gen: 0 };
    cache.set(key, fresh);
    return fresh;
  }

  // The one rule for applying anything computed across an await: add what the
  // entry has no opinion about, and change nothing else. A thread the entry
  // holds is the copy being edited (cache wins per thread); a thread it has
  // removed is a deletion it still owes the file. Both blockers this file was
  // rewritten for were the other shape — a map snapshotted before an await and
  // assigned back after it, erasing whatever was created or deleted in between.
  function addMissing(entry: Entry, from: ThreadMap): void {
    for (const [id, thread] of Object.entries(from)) {
      if (id in entry.threads || entry.removed.has(id)) continue;
      // The other half of the cascade, paid on the way back in. Deleting a
      // parent deletes its asides, but per-record sync merge has no referential
      // integrity (platform/sync/merge/records.ts): an aside another device
      // edited outranks this device's delete and comes back off the file with
      // its parent gone. On the device whose user asked for the deletion the
      // answer is to finish it — the parent's id is in `removed` for good, so
      // the aside is taken out with it and named too, or the next merge reads it
      // straight back in.
      if (thread.parentThreadId && entry.removed.has(thread.parentThreadId)) {
        entry.removed.add(id);
        continue;
      }
      entry.threads[id] = thread;
    }
  }

  // The same rule inside a thread the entry holds and the file has too, one
  // message at a time (mergeMessages). In place: whoever holds the thread sees
  // what came in.
  function mergeIn(entry: Entry, from: ThreadMap): void {
    for (const [id, thread] of Object.entries(entry.threads)) {
      const theirs = from[id];
      if (!theirs) continue;
      const next = mergeMessages(id, thread.messages, theirs.messages, entry.owed.get(id));
      if (next) thread.messages.splice(0, thread.messages.length, ...next);
    }
  }

  function owe(entry: Entry, threadId: string, message: ThreadMessage): void {
    let keys = entry.owed.get(threadId);
    if (!keys) entry.owed.set(threadId, (keys = new Map()));
    keys.set(messageKey(threadId, message), entry.gen);
  }

  // A write that landed paid every change it carried: every one made at or
  // before `sealed`, the gen its bytes were taken at. A change made while they
  // were in the air is newer than what they say, and stays owed.
  function settle(entry: Entry, sealed: number): void {
    for (const [threadId, keys] of entry.owed) {
      for (const [key, gen] of keys) if (gen <= sealed) keys.delete(key);
      if (keys.size === 0) entry.owed.delete(threadId);
    }
  }

  // Every message a merge added to a thread that was held before it, or put
  // over the held copy, told to the channel the way a local append is — so a
  // conversation on screen shows what the other device wrote. A message the
  // merge kept is the object it was, so it is not told twice.
  function announceMerged(key: string, held: HeldMessages, now: ThreadMap): void {
    for (const [threadId, before] of held) {
      const thread = now[threadId];
      if (!thread) continue;
      for (const message of thread.messages) {
        const was = before.get(messageKey(threadId, message));
        if (was && sameMessage(was, message)) continue;
        try {
          io.onAppend?.({ key, threadId, message, ...(was ? { update: true as const } : {}) });
        } catch (e) {
          console.error(`thread append listener failed for ${key}`, e);
        }
      }
    }
  }

  // Keys whose write has begun and not finished. The debounced writer stops
  // calling a key pending the moment its write starts, and a load landing in
  // that window would take the file — which does not have the edit being
  // written yet — for the whole truth.
  const writing = new Set<string>();

  // The file as a writer must see it. A read that fails throws: nothing is known
  // to be wrong with the file, so nothing may be put over it. Bytes that will
  // not parse are a different answer — they are moved aside first, and then "no
  // threads" is the truth about what is left, so the session's messages land
  // instead of every write for this book being refused for good.
  async function readForWrite(key: string): Promise<ThreadMap> {
    const file = threadFileName(key);
    const text = await io.read(file);
    if (text === null) return {};
    try {
      return parseThreads(text);
    } catch (e) {
      // Named here rather than by the channel: the corrupt-file scope carries no
      // log line of its own, because the store reporting one has already said
      // which file and which parse error (atomic-fs does the same).
      console.error(`failed to parse ${file}`, e);
      // A quarantine that fails throws out of the write: the bad bytes are still
      // where they were, and nothing may be put over them.
      const savedAs = await io.quarantine(file);
      io.onCorrupt?.({ file, savedAs });
      return {};
    }
  }

  // Read-modify-write, always. The alternative is to write the cache straight
  // out whenever the store believes it read the file first, and that belief is
  // one more thing that can be wrong: a cache that was dropped, or that was
  // never loaded because the caller reached a create path before its load
  // resolved, then writes an empty map over the file. Re-reading costs one IPC
  // round-trip per debounce window and removes the whole class.
  //
  // A thread only the file has (another device's, pulled under us) is kept as it
  // is rather than erased, which is what v1 per-file LWW used to do to it. A
  // thread both have is this process's copy with the file's messages merged in
  // (mergeMessages): its own fields, the messages it changed, and every message
  // the file has besides — the ones another device wrote into it while this one
  // had the thread open, which writing the cached thread whole used to erase.
  async function writeMerged(key: string): Promise<void> {
    const entry = cache.get(key);
    // Nothing held for this key: there is nothing to say about the file, and
    // saying "{}" is exactly the bug this store is written against.
    if (!entry) return;
    writing.add(key);
    entry.gen++;
    let landed = false;
    let sealed = entry.gen;
    try {
      const onDisk = await readForWrite(key);
      // Taken here, with no await between this and the write: everything the
      // entry holds at the moment the bytes are handed over goes out with them,
      // including a thread created while the file was being read.
      sealed = entry.gen;
      const merged: ThreadMap = { ...onDisk, ...entry.threads };
      for (const [id, thread] of Object.entries(entry.threads)) {
        const theirs = onDisk[id];
        if (!theirs) continue;
        const messages = mergeMessages(id, thread.messages, theirs.messages, entry.owed.get(id));
        if (messages) merged[id] = { ...thread, messages };
      }
      for (const id of entry.removed) delete merged[id];
      // Same cascade, applied to the bytes about to go out: an aside the file
      // still has whose parent this process deleted goes with it, and is named
      // so the merge after this one does not put it back.
      //
      // Only ids the file brought. A thread the entry holds is never taken out
      // here: that is how the file and the cache came to disagree — the id was
      // dropped from the bytes, kept in memory, and everything typed into it
      // afterwards was written and thrown away by turns depending on which write
      // path ran. Whatever the entry holds, the entry decides (removeFrom).
      for (const [id, thread] of Object.entries(merged)) {
        if (id in entry.threads) continue;
        if (thread.parentThreadId && entry.removed.has(thread.parentThreadId)) {
          entry.removed.add(id);
          delete merged[id];
        }
      }
      await io.write(threadFileName(key), JSON.stringify({ threads: merged }, null, 2));
      // Applied to the entry as it is now, not as `merged` left it: a thread
      // created while the bytes were in the air belongs to the live entry, and
      // assigning `merged` over it is how the top-bar button ended up holding a
      // thread the store did not have and every message typed into it was lost.
      // Merged before the debt is settled, so a message taken out while the
      // bytes were in the air is not read back in from the file they replaced.
      const held = heldMessages(entry.threads);
      mergeIn(entry, onDisk);
      addMissing(entry, onDisk);
      entry.reconciled = true;
      landed = true;
      announceMerged(key, held, entry.threads);
    } finally {
      // The other half of the bump at the top, and the reason a read cannot
      // outlive this write unnoticed: `writing` stops being true here, so this
      // is the last moment anything can say the file moved on. Bumped however
      // the write ended — one that threw leaves the entry holding the only copy
      // of what it was carrying, and adopting the file over that loses it just
      // the same.
      //
      // The debt is paid in the same step: a read that began before this write
      // and answers after it holds the bytes this write replaced, and the gen it
      // took no longer matches, so it is never merged against a debt that is gone.
      entry.gen++;
      if (landed) settle(entry, sealed);
      writing.delete(key);
    }
  }

  // The way out of the app. On iOS the webview is suspended at pagehide with
  // whatever has not been written yet still in memory, so this is the last
  // chance the session's final message gets — and it gets one IPC to take it,
  // not two.
  //
  // A reconciled entry is written straight out, unmerged. There is no other
  // writer in this process on the way out, the entry is the file plus this
  // session's edits, and reading first buys a merge that can only lose: a read
  // that fails would leave this path writing nothing at all, which is the exact
  // failure it exists to prevent.
  //
  // An entry that has never been reconciled is the one case where writing it out
  // is the incident — a book whose file was never read holds one new thread and
  // nothing else. That one reads first and, if the read fails, writes nothing,
  // because there is nothing safe to write.
  async function writeOnExit(key: string): Promise<void> {
    const entry = cache.get(key);
    if (!entry) return;
    if (!entry.reconciled) return writeMerged(key);
    // `removed` is applied even though nothing it names can be in `threads`
    // (removeFrom takes both together). It is one line, and it makes this path's
    // guarantee local: the write that skips the merge cannot be the one that
    // resurrects a conversation the reader deleted.
    const out: ThreadMap = { ...entry.threads };
    for (const id of entry.removed) delete out[id];
    await io.write(threadFileName(key), JSON.stringify({ threads: out }, null, 2));
  }

  const writer: DebouncedWriter<string> = createDebouncedWriter<string>({
    write: writeMerged,
    writeOnExit,
    debounceMs: SAVE_DEBOUNCE,
    onError: io.onError,
    timer: io.timer,
    exit: io.exit,
  });

  const schedule = (key: string): void => writer.schedule(key);

  // Load a document's threads. Missing file is normal ({}); read/parse errors
  // rethrow so the caller can warn — and so the top-bar button says so instead
  // of starting a second conversation. Nothing is quarantined here: a file the
  // user still has is worth a sentence, and the writer moves it aside only when
  // it would otherwise be stuck refusing writes forever.
  //
  // `pulled` is the sync pull's re-read (drop): every message it brings into a
  // thread this process already held, and every held message it replaces with a
  // longer or edited version, is announced (announceMerged). A message this
  // process is still writing is its own copy, so it is neither announced nor
  // put back to what the file last had of it.
  async function load(bookId: string, pulled = false): Promise<ThreadMap> {
    const before = cache.get(bookId)?.gen;
    const text = await io.read(threadFileName(bookId));
    const onDisk = text === null ? {} : parseThreads(text);
    const entry = entryFor(bookId);
    // Nothing happened to the entry while the file was being read: what came
    // back describes the entry it is about to be applied to. A changed `gen`
    // catches a read slower than a whole debounce-and-write cycle, whose answer
    // is a file that no longer exists by the time it arrives — and whose
    // messages are no newer than the ones that write read, merged and kept.
    const quiet = entry.gen === (before ?? 0);
    // The file is this book's whole truth only when nothing of the entry is
    // still on its way to disk either. `isPending` and `writing` are the two
    // halves of "on its way".
    const current = quiet && !writer.isPending(bookId) && !writing.has(bookId);
    const held = pulled ? heldMessages(entry.threads) : null;
    // Adopt it: a thread another device deleted goes away here. The entry object
    // itself is kept rather than replaced — a write in the air holds it — and
    // this process's own deletions still outrank the file until they are paid.
    if (current) for (const id of Object.keys(entry.threads)) delete entry.threads[id];
    // Busy, and still describing it: the threads the entry holds keep their own
    // copy and take the file's messages besides (pitfall 712).
    else if (quiet) mergeIn(entry, onDisk);
    addMissing(entry, onDisk);
    entry.reconciled = true;
    if (held) announceMerged(bookId, held, entry.threads);
    return entry.threads;
  }

  // The on-disk threads of a book, without touching the cache — the sweep's read
  // path, for the same reason as peekAnnotations. A book that is open answers from
  // disk here, at most one debounce behind, rather than from the live cache.
  async function peek(bookId: string): Promise<Thread[]> {
    try {
      const text = await io.read(threadFileName(bookId));
      return text === null ? [] : Object.values(parseThreads(text));
    } catch {
      return [];
    }
  }

  // What every creation path goes through. The three doors differ only in which
  // of the optional markers they fill in, so they hand those over by name — a
  // fourth positional flag beside `annotationId` would be unreadable at the call
  // site and is exactly how `book` gets set on something that is not the lesson.
  type ThreadInit = Pick<Thread, "book" | "parentThreadId" | "asideAnchor">;

  /**
   * Take a set of conversations under this key, as they are.
   *
   * For a document that replaced another (reading/translate/replace.ts): the
   * file is keyed by book id, so a new file means a new key, and a conversation
   * that does not move is a conversation the reader loses by having the article
   * translated. Ids, messages, anchors and timestamps are kept exactly; only
   * `path` is rewritten, because it names the book the file is for.
   *
   * The caller loads the destination first — this merges into whatever is
   * already under the key rather than replacing it, and an unreconciled entry
   * would be written without the file having been read.
   */
  function adopt(bookId: string, threads: readonly Thread[]): void {
    if (threads.length === 0) return;
    const entry = entryFor(bookId);
    for (const thread of threads) {
      entry.threads[thread.id] = { ...thread, path: bookId };
      entry.removed.delete(thread.id);
    }
    entry.gen++;
    schedule(bookId);
  }

  function create(
    bookId: string,
    annotationId: string,
    threadId: string,
    init: ThreadInit = {},
  ): Thread {
    const entry = entryFor(bookId);
    const thread: Thread = {
      id: threadId,
      annotationId,
      ...(init.book ? { book: init.book } : {}),
      ...(init.parentThreadId ? { parentThreadId: init.parentThreadId } : {}),
      ...(init.asideAnchor ? { asideAnchor: init.asideAnchor } : {}),
      path: bookId,
      createdAt: Date.now(),
      messages: [],
    };
    entry.threads[threadId] = thread;
    entry.removed.delete(threadId);
    entry.gen++;
    schedule(bookId);
    return thread;
  }

  // The asides branched off one thread, from the cache. One level deep, so this
  // is the whole tree below `threadId`.
  function asidesOf(bookId: string, threadId: string): Thread[] {
    const held = cache.get(bookId);
    if (!held) return [];
    return Object.values(held.threads).filter((t) => t.parentThreadId === threadId);
  }

  // The one way a thread leaves an entry, so the cache and the file cannot end
  // up saying different things about the same id. A conversation takes its
  // asides with it — deleting the lesson deletes what hangs off it — and every
  // id that goes is named in `removed`, or the next read-modify-write reads it
  // straight back in (docs/13).
  //
  // Named ids are gone from `threads` as well, always. An id in both is the
  // shape this store exists to make impossible: `get` keeps answering with a
  // thread the file does not have, `append` writes messages the debounced write
  // then drops, and the exit path — which writes the entry unmerged — puts it
  // back with them.
  function removeFrom(entry: Entry, threadId: string): string[] {
    if (!(threadId in entry.threads)) return [];
    const gone = [
      threadId,
      ...Object.values(entry.threads)
        .filter((t) => t.parentThreadId === threadId)
        .map((t) => t.id),
    ];
    for (const id of gone) {
      delete entry.threads[id];
      entry.removed.add(id);
    }
    entry.gen++;
    return gone;
  }

  // Merge a patch into the message identified by id or timestamp. The card
  // actions use this to record later state, and dictation replaces only text.
  function patch(bookId: string, threadId: string, stamp: number | string, fields: Partial<ThreadMessage>): void {
    const entry = cache.get(bookId);
    const thread = entry?.threads[threadId];
    if (!entry || !thread) return;
    const i = thread.messages.findIndex((m) => typeof stamp === "string" ? m.id === stamp : m.ts === stamp);
    if (i < 0) return;
    const message = { ...thread.messages[i], ...fields };
    thread.messages[i] = message;
    entry.gen++;
    owe(entry, threadId, message);
    schedule(bookId);
    if (message.voice || (message.role === "user" && fields.text !== undefined)) {
      io.onAppend?.({ key: bookId, threadId, message, update: true });
    }
  }

  return {
    load: (bookId) => load(bookId),
    peek,
    // A sync pull replaced the file under us. Re-read it rather than throw the
    // cached copy away: an absent entry reads as "this book has no threads",
    // and that is what sent the top-bar AI button off to start a second
    // conversation over a history it could not see. The re-read is allowed to
    // be asynchronous and is allowed to fail, because it is no longer what
    // keeps the file safe — the writer's merge is — and because load applies
    // what comes back to the live entry instead of installing it over one.
    drop: (bookId) => {
      void load(bookId, true).catch((e: unknown) => io.onError?.(e));
    },
    get: (bookId, threadId) => cache.get(bookId)?.threads[threadId],
    // Every thread this process holds for a book. The read behind anything that
    // has to see a conversation's neighbours — its asides, its parent — without
    // a store method per question.
    list: (bookId) => Object.values(cache.get(bookId)?.threads ?? {}),
    // The book-level thread for a document, if one has ever been created. There
    // is at most one per book (the top-bar button reopens it rather than making
    // more), so this answers with the oldest if a past bug left two.
    //
    // An aside is skipped on both counts. It never carries `book`, and the
    // parent link is checked as well rather than trusted to be absent, because
    // this is what the top-bar button opens: answering with an aside would put
    // the reader's side conversation where the lesson goes.
    getBook: (bookId) => {
      const held = cache.get(bookId);
      if (!held) return undefined;
      let found: Thread | undefined;
      for (const t of Object.values(held.threads)) {
        if (!t.book || threadKind(t) !== "book") continue;
        if (!found || t.createdAt < found.createdAt) found = t;
      }
      return found;
    },
    asides: asidesOf,
    // Asides whose parent is not in the file — a delete that a concurrent edit
    // on another device outran (the note on addMissing). Kept rather than
    // reaped: this device's user deleted nothing, and throwing away the side
    // conversation they were in the middle of because another device deleted the
    // lesson is the destructive direction. Enumerated here so the thread list
    // has a door to them; distillation gives each one a unit of its own
    // (memory/observations/arrears.ts), so what the reader said still lands in
    // memory whether or not anyone reopens it.
    orphanAsides: (bookId) => {
      const held = cache.get(bookId);
      if (!held) return [];
      return Object.values(held.threads).filter(
        (t) => t.parentThreadId !== undefined && !(t.parentThreadId in held.threads),
      );
    },
    adopt,
    create: (bookId, annotationId, threadId) => create(bookId, annotationId, threadId),
    // Create the book-level thread (docs/03: the top-bar AI button's
    // selection-free entry). No annotation anchor; the `book` marker is how it's
    // found again.
    createBook: (bookId, threadId) => create(bookId, "", threadId, { book: true }),
    // Create an aside off a live conversation (docs/03). Never `book`, whatever
    // the parent is: the parent link and the top-bar button's marker are the two
    // things that must not be true of the same record.
    createAside: (bookId, threadId, init) =>
      create(bookId, init.annotationId ?? "", threadId, {
        parentThreadId: init.parentThreadId,
        ...(init.asideAnchor ? { asideAnchor: init.asideAnchor } : {}),
      }),
    // Remove a thread from its file by id, and the asides branched off it with
    // it — there is one delete, and this is the answer for a caller that only
    // wants to know whether the thread was there. The file stays and is
    // rewritten without them — an in-file edit, so per-file LWW sync carries the
    // removal to other devices (unlike a whole-file deletion, which v1 sync does
    // not propagate). The threads' images under images/threads/<threadId>/ are
    // the caller's to delete (thread-images.ts: deleteThreadImages). No-op
    // when the thread is already gone.
    remove: (bookId, threadId) => {
      const held = cache.get(bookId);
      if (!held) return false;
      const gone = removeFrom(held, threadId);
      if (gone.length === 0) return false;
      schedule(bookId);
      return true;
    },
    // The same delete, answering with every id that went — the caller needs them
    // for whatever else is keyed by thread id (a live turn, staged images, an
    // event line). Deleting an aside takes only the aside: it has no children,
    // and its parent is the conversation the reader is still in.
    removeTree: (bookId, threadId) => {
      const held = cache.get(bookId);
      if (!held) return [];
      const gone = removeFrom(held, threadId);
      if (gone.length > 0) schedule(bookId);
      return gone;
    },
    append: (bookId, threadId, message) => {
      const entry = cache.get(bookId);
      const thread = entry?.threads[threadId];
      if (!entry || !thread) return undefined;
      // The id is minted here rather than at each of the dozen call sites, so
      // no path can append a message without one. A caller that already has an
      // id keeps it (a resend, a test); the stored object is a copy, so nothing
      // the caller still holds is mutated behind its back.
      const stored = message.id ? message : { id: newThreadMessageId(), ...message };
      const next = thread.messages.findIndex((row) =>
        row.ts > stored.ts && (stored.voice || stored.insertByTime || row.insertByTime),
      );
      if (next < 0) thread.messages.push(stored);
      else thread.messages.splice(next, 0, stored);
      entry.gen++;
      schedule(bookId);
      // After the message is in the thread, so a listener that reads the store
      // back sees what it is being told about. A listener exists to display
      // something; one that throws must not turn an append that happened into
      // one that failed.
      try {
        io.onAppend?.({ key: bookId, threadId, message: stored });
      } catch (e) {
        console.error(`thread append listener failed for ${bookId}`, e);
      }
      return thread;
    },
    patch,
    correctDictation: (bookId, threadId, id, before, after) => {
      if (after === before) return;
      const message = cache.get(bookId)?.threads[threadId]?.messages.find((row) => row.id === id);
      if (message?.role !== "user" || message.text !== before) return;
      markVoiceCorrection(before, after);
      patch(bookId, threadId, id, { text: after });
    },
    // Take one message out of a conversation, found by its stamp as patch finds
    // it. Only for a row that stands for something now gone — an aside's
    // receipt once its last aside is deleted (reading/delete/delete-thread.ts).
    removeMessage: (bookId, threadId, ts) => {
      const entry = cache.get(bookId);
      const thread = entry?.threads[threadId];
      if (!entry || !thread) return;
      const i = thread.messages.findIndex((m) => m.ts === ts);
      if (i < 0) return;
      const [gone] = thread.messages.splice(i, 1);
      entry.gen++;
      // Named, or the next merge reads it straight back in off the file.
      owe(entry, threadId, gone);
      schedule(bookId);
    },
    // Park the conversation on a chapter, or clear it (docs/09). Written on the
    // thread rather than beside it because it is what the next turn of *this*
    // conversation loads, and a book with two conversations open must not have
    // one of them decide what the other is about.
    setFocusChapter: (bookId, threadId, chapter) => {
      const entry = cache.get(bookId);
      const thread = entry?.threads[threadId];
      if (!entry || !thread) return;
      const next = chapter === null ? undefined : Math.round(chapter);
      if (thread.focusChapter === next) return;
      if (next === undefined) delete thread.focusChapter;
      else thread.focusChapter = next;
      entry.gen++;
      schedule(bookId);
    },
    // File the conversation under a topic, or unfile it (docs/21). On the thread
    // for the same reason the chapter is: two conversations in one file are two
    // conversations, and an info day's file holds one per briefing and one per
    // article. Written only where the reader confirmed a proposal.
    setTopic: (bookId, threadId, topicId) => {
      const entry = cache.get(bookId);
      const thread = entry?.threads[threadId];
      if (!entry || !thread) return;
      const next = topicId === null || topicId === "" ? undefined : topicId;
      if (thread.topicId === next) return;
      if (next === undefined) delete thread.topicId;
      else thread.topicId = next;
      entry.gen++;
      schedule(bookId);
    },
    flush: writer.flush,
  };
}

// A conversation the app is showing can be written to by something that is not
// the view: a delegated run answered by the soul (soul/bell.ts) appends its
// reply to the thread it was sent from, whoever is looking at it. Without this
// the view learns nothing — it holds its rows in React state, and the reader
// who stayed in the conversation to wait sees an empty screen until they close
// it and open it again (docs/68).
//
// Module-level rather than per-store, so a store rebuilt for a test does not
// take the app's listeners with it, and a store a test builds announces to its
// own io.onAppend and to nobody else.
const appendListeners = new Set<(append: ThreadAppend) => void>();

/**
 * Hear about every message appended through this module's appendMessage, after
 * it is in the thread. Returns the undo.
 *
 * Also every message a sync pull adds to a thread this process holds (the
 * store's drop, and the merge each write makes): the same announcement, so a
 * view does not need to know which device wrote it. A pulled version of a
 * message the thread already held comes the same way, marked `update`.
 */
export function onThreadMessage(listener: (append: ThreadAppend) => void): () => void {
  appendListeners.add(listener);
  return () => {
    appendListeners.delete(listener);
  };
}

function announceAppend(append: ThreadAppend): void {
  for (const listener of [...appendListeners]) {
    try {
      listener(append);
    } catch (e) {
      console.error(`thread append listener failed for ${append.key}`, e);
    }
  }
}

function liveStore(): ThreadStore {
  return createThreadStore({
    read: readTextOrNull,
    write: writeTextAtomic,
    quarantine: quarantineFile,
    onError: (e) => reportStoreError("threads", e),
    onCorrupt: (report) => reportStoreError("corrupt-file", report),
    onAppend: announceAppend,
  });
}

let store = liveStore();

// The store as this module was first imported with. `drop` is not this: it
// re-reads the file over the cached entry, and a thread the cache already holds
// outranks what comes back — which is right for a sync pull and useless to a
// test, whose next case shares the process and gets the previous one's messages
// appended to the same thread id.
export function rebuildThreadStoreForTests(): void {
  store = liveStore();
}

export const loadThreads = (bookId: string): Promise<ThreadMap> => store.load(bookId);
export const peekThreads = (bookId: string): Promise<Thread[]> => store.peek(bookId);
export const dropThreadCache = (bookId: string): void => store.drop(bookId);
export const getThread = (bookId: string, threadId: string): Thread | undefined =>
  store.get(bookId, threadId);
export const listThreads = (bookId: string): Thread[] => store.list(bookId);
export const getBookThread = (bookId: string): Thread | undefined => store.getBook(bookId);
export const adoptThreads = (bookId: string, threads: readonly Thread[]): void =>
  store.adopt(bookId, threads);
export const createThread = (bookId: string, annotationId: string, threadId: string): Thread =>
  store.create(bookId, annotationId, threadId);
export const createBookThread = (bookId: string, threadId: string): Thread =>
  store.createBook(bookId, threadId);
export const createAsideThread = (bookId: string, threadId: string, init: AsideInit): Thread =>
  store.createAside(bookId, threadId, init);
// Deletes a conversation and its asides, with every id that went named back.
// Whatever else is keyed by thread id — a live turn, staged images — is cleared
// from those names.
export const deleteThreadTree = (bookId: string, threadId: string): string[] =>
  store.removeTree(bookId, threadId);
export const appendMessage = (
  bookId: string,
  threadId: string,
  message: ThreadMessage,
): Thread | undefined => store.append(bookId, threadId, message);
export const patchThreadMessage = (
  bookId: string,
  threadId: string,
  stamp: number | string,
  patch: Partial<ThreadMessage>,
): void => store.patch(bookId, threadId, stamp, patch);

/** Replace the matching provisional dictation while it still says what ASR saved. */
export const correctThreadDictation = (
  bookId: string,
  threadId: string,
  id: string,
  before: string,
  after: string,
): void => store.correctDictation(bookId, threadId, id, before, after);

export const removeThreadMessage = (bookId: string, threadId: string, ts: number): void =>
  store.removeMessage(bookId, threadId, ts);
export const setThreadFocusChapter = (
  bookId: string,
  threadId: string,
  chapter: number | null,
): void => store.setFocusChapter(bookId, threadId, chapter);
export const setThreadTopic = (
  bookId: string,
  threadId: string,
  topicId: string | null,
): void => store.setTopic(bookId, threadId, topicId);
// Write out whatever edits are still scheduled. The store coalesces writes, so a
// caller that has to know the file on disk says what it just said — deleting a
// topic, which unfiles conversations across many files at once — asks for this
// on the way out.
export const flushThreads = (): Promise<void> => store.flush();
