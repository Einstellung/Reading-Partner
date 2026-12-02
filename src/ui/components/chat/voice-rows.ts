import { useCallback, useMemo, useSyncExternalStore } from "react";
import { callPreviews, subscribeCallPreviews, type CallThread } from "../../../soul/voice/live/call-transcript";
import { insertSpokenRow } from "../../../reading/turn/call-state";
import type { ThreadMessage } from "./types";

export function withVoicePreviews(
  messages: ThreadMessage[],
  previews: readonly ThreadMessage[],
): ThreadMessage[] {
  let rows = messages;
  for (const preview of previews) {
    if (rows.some((row) => row.id === preview.id)) continue;
    rows = insertSpokenRow(rows, { ...preview, voicePreview: true });
  }
  return rows;
}

export function useVoiceRows(messages: ThreadMessage[], thread?: CallThread): ThreadMessage[] {
  const key = thread?.key;
  const threadId = thread?.threadId;
  const snapshot = useCallback(
    () => callPreviews(key && threadId ? { key, threadId } : null),
    [key, threadId],
  );
  const previews = useSyncExternalStore(subscribeCallPreviews, snapshot);
  return useMemo(() => withVoicePreviews(messages, previews), [messages, previews]);
}
