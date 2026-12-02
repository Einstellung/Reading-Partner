import { useEffect, useState } from "react";
import { getThread, onThreadMessage } from "../../../platform/app/threads";
import type { CallThread } from "../../../soul/voice/live/call-transcript";
import { rehydrateMessage } from "../chat/chatParts";
import type { ThreadMessage } from "../chat/types";
import { useVoiceRows } from "../chat/voice-rows";
import { resolveVoiceThread } from "./voice-destination";

const EMPTY: ThreadMessage[] = [];

export function useVoiceBookThread(bookId: string, conversation?: CallThread): ThreadMessage[] {
  const threadKey = conversation?.key;
  const threadId = conversation?.threadId;
  const [state, setState] = useState<{ thread: CallThread; messages: ThreadMessage[] } | null>(null);
  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    const target = threadKey && threadId
      ? Promise.resolve({ key: threadKey, threadId })
      : resolveVoiceThread({ place: "book", bookId });
    void target.then((thread) => {
      if (!active) return;
      const reload = () => {
        const messages = getThread(thread.key, thread.threadId)?.messages.map(rehydrateMessage) ?? [];
        setState({ thread, messages });
      };
      stop = onThreadMessage((append) => {
        if (append.key === thread.key && append.threadId === thread.threadId) reload();
      });
      reload();
    }).catch((error) => console.error("voice captions could not be opened", error));
    return () => {
      active = false;
      stop?.();
    };
  }, [bookId, threadKey, threadId]);

  const visible = state?.thread.key === (threadKey ?? bookId) &&
    (threadId === undefined || state.thread.threadId === threadId) ? state : null;
  return useVoiceRows(visible?.messages ?? EMPTY, visible?.thread);
}
