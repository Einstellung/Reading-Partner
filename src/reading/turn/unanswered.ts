// A reader's line that nothing answered, found when the conversation is opened.
//
// A turn's failure row lives on screen only (session/use-call.ts showFailure);
// the thread file keeps the reader's line and nothing under it. So a turn that
// failed, or was lost with the webview that ran it (iOS reloads a webview it
// killed in the background), reopens as a question with no reply, no error and
// no Retry. This says when to put the failure row back.
//
// Only a line said longer ago than the stall window counts: a turn on another
// device, or one this device is still starting, has had that long to be heard
// from (legion/durable/stall.ts).

import { TURN_STALL_MS } from "../../legion/durable/stall";
import type { ThreadMessage } from "../../platform/app/threads";

/** What the row says. */
export const UNANSWERED_TEXT = "No reply came back for this message.";

/**
 * The reader's line nothing answered: the newest typed row in the file is the
 * reader's, and it was said at least `afterMs` before `now`. Spoken and
 * time-inserted rows are left out; they land out of order (threads.ts).
 */
export function unansweredLine(
  messages: readonly ThreadMessage[],
  now: number,
  afterMs: number = TURN_STALL_MS,
): ThreadMessage | undefined {
  let newest: ThreadMessage | undefined;
  for (const message of messages) {
    if (message.voice || message.insertByTime) continue;
    if (!newest || message.ts >= newest.ts) newest = message;
  }
  if (newest?.role !== "user") return undefined;
  return now - newest.ts >= afterMs ? newest : undefined;
}
