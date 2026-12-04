// What lands in the door's conversation through the thread store while it is
// open (use-door-chat.ts): this view's own lines, the runtime's landed rows, a
// bell, the brief's opening. Listened to from the moment the thread is loaded,
// not from the render after it: the opening is appended as soon as the day's
// file has been read, which on a fast disk is before that render, and an append
// nobody was listening to never reaches the screen.

import { insertSpokenRow, type CallRow } from "../../../reading/turn/call-state";
import { onThreadMessage, type ThreadMessage } from "../../../platform/app/threads";

type Row = Pick<CallRow, "ts" | "id" | "voice" | "insertByTime" | "streaming"> & { role: string; text?: string };

function matches(row: Row, existing: Row): boolean {
  if (row.voice || existing.voice || row.insertByTime || existing.insertByTime) return row.id !== undefined && row.id === existing.id;
  return row.ts === existing.ts && row.role === existing.role;
}

/**
 * The rows on screen with one that arrived added, unless a row with its role
 * and timestamp is there already. A settled ai row there that says something
 * else is replaced by it: a turn's end drawn from a stale view leaves the
 * reply's row empty (docs/pitfall/1002).
 */
export function withArrivedRow<T extends Row>(rows: T[], row: T): T[] {
  const i = rows.findIndex((m) => matches(row, m));
  if (i < 0) return row.voice || row.insertByTime ? insertSpokenRow(rows, row) : [...rows, row];
  const there = rows[i]!;
  if (row.role !== "ai" || there.streaming || there.text === row.text) return rows;
  const next = rows.slice();
  next[i] = row;
  return next;
}

/**
 * The rows on screen with the one under this row's role and timestamp swapped
 * for it: a later version of a message already drawn, pulled from another
 * device. Every other row is kept as the object it was, and a row that is not
 * on screen stays off it.
 */
export function withUpdatedRow<T extends Row>(rows: T[], row: T): T[] {
  const i = rows.findIndex((m) => matches(row, m));
  if (i < 0) return rows;
  const next = rows.slice();
  next[i] = row;
  return next;
}

/**
 * Hear the messages appended to one thread under `key`, and with `update` the
 * later versions of messages it already held (ThreadAppend). Returns the undo.
 */
export function listenToThread(
  key: string,
  threadId: string,
  arrived: (message: ThreadMessage, update: boolean) => void,
  listen: typeof onThreadMessage = onThreadMessage,
): () => void {
  return listen((append) => {
    if (append.key === key && append.threadId === threadId) arrived(append.message, append.update === true);
  });
}
