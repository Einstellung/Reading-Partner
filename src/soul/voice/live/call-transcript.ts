// One thread row per spoken line. A preview reserves the row's identity and
// destination. The settled transcript can arrive after the reader moves to
// another conversation or sends a typed message in the meantime.

import { newThreadMessageId, type ThreadMessage } from "../../../platform/app/threads";

export interface CallThread {
  key: string;
  threadId: string;
}

export interface CallLine {
  key: string;
  role: "user" | "ai";
  text: string;
  corrected?: true;
}

type VoiceMessage = Pick<ThreadMessage, "role" | "text" | "ts"> & { id: string; voice: true };

interface UserPatch {
  expectedText: string;
  corrected?: true;
}

export interface CallTranscriptDeps {
  append(key: string, threadId: string, message: VoiceMessage): void;
  patch(key: string, threadId: string, id: string, patch: { text: string }, user?: UserPatch): void;
  now(): number;
  preview?(thread: CallThread, message: VoiceMessage): void;
  clear?(thread: CallThread, id: string): void;
}

interface Line {
  threads: Promise<readonly CallThread[]>;
  message: VoiceMessage;
  settled: boolean;
}

export function callTranscriptWriter(
  target: readonly CallThread[] | (() => Promise<readonly CallThread[]>),
  deps: CallTranscriptDeps,
) {
  const lines = new Map<string, Line>();
  let last = 0;
  let pending = Promise.resolve();

  function lineAt({ key, role, text }: CallLine): Line {
    const existing = lines.get(key);
    if (existing) return existing;
    const ts = Math.max(deps.now(), last + 1);
    last = ts;
    const line = {
      threads: Promise.resolve(typeof target === "function" ? target() : target),
      message: { id: newThreadMessageId(), role, text, ts, voice: true as const },
      settled: false,
    };
    // The same promise may be used by several updates to this line.
    void line.threads.catch(() => {});
    lines.set(key, line);
    return line;
  }

  function each(line: Line, run: (thread: CallThread) => void) {
    if (typeof target !== "function") {
      for (const thread of target) run(thread);
      return;
    }
    pending = pending.then(async () => {
      for (const thread of await line.threads) run(thread);
    }).catch((error) => console.error("voice transcript could not be filed", error));
  }

  function write(entry: CallLine) {
    const line = lineAt(entry);
    const { message, settled } = line;
    const user = entry.role === "user" ? { expectedText: message.text, corrected: entry.corrected } : undefined;
    message.text = entry.text;
    line.settled = true;
    each(line, (thread) => {
      if (settled) deps.patch(thread.key, thread.threadId, message.id, { text: entry.text }, user);
      else deps.append(thread.key, thread.threadId, { ...message, text: entry.text });
      deps.clear?.(thread, message.id);
    });
  }

  function clear(key: string) {
    const line = lines.get(key);
    if (line && !line.settled) each(line, (thread) => deps.clear?.(thread, line.message.id));
  }

  return Object.assign(write, {
    preview(entry: CallLine) {
      if (!deps.preview || !entry.text.trim()) return;
      const line = lineAt(entry);
      if (line.settled) return;
      each(line, (thread) => deps.preview?.(thread, { ...line.message, text: entry.text }));
    },
    clear,
    async end() {
      for (const key of lines.keys()) clear(key);
      await pending;
      lines.clear();
    },
  });
}

const EMPTY: readonly VoiceMessage[] = [];
const previews = new Map<string, readonly VoiceMessage[]>();
const listeners = new Set<() => void>();

const address = (thread: CallThread) => JSON.stringify([thread.key, thread.threadId]);

export function callPreviews(thread: CallThread | null): readonly VoiceMessage[] {
  return thread ? previews.get(address(thread)) ?? EMPTY : EMPTY;
}

export function subscribeCallPreviews(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function updatePreviews(thread: CallThread, next: readonly VoiceMessage[]) {
  const key = address(thread);
  if (next.length) previews.set(key, next);
  else previews.delete(key);
  for (const listener of listeners) listener();
}

export function showCallPreview(thread: CallThread, message: VoiceMessage): void {
  const rows = callPreviews(thread);
  const at = rows.findIndex((row) => row.id === message.id);
  if (at < 0) updatePreviews(thread, [...rows, message]);
  else if (rows[at].text !== message.text) {
    updatePreviews(thread, rows.map((row, index) => index === at ? message : row));
  }
}

export function clearCallPreview(thread: CallThread, id: string): void {
  const rows = callPreviews(thread);
  const next = rows.filter((row) => row.id !== id);
  if (next.length !== rows.length) updatePreviews(thread, next);
}
