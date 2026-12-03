import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { appBox } from "../../../box";
import { isExit, type BoxItem } from "../../../box/types";
import { appendMessage, flushThreads, getThread } from "../../../platform/app/threads";
import type { CallThread } from "../../../soul/voice/live/call-transcript";
import { rehydrateMessage, type CardActionHandler } from "../chat/chatParts";
import type { ThreadMessage } from "../chat/types";
import { dismissBoxItem, followBoxIntake, markBoxItemTold } from "./box-follow";
import { boxCardGesture, boxDeliveryRows, deliveredBoxItems, visibleBoxRows } from "./box-timeline";
import { staysUntilDecided } from "./box-jump";
import type { BoxItems } from "./use-box-items";

export type ChatBoxTap = (box: BoxItems, opening?: boolean) => boolean;

export interface ReaderBoxBinding {
  boxTapRef?: { current: ChatBoxTap | null };
}

type BoxThread = CallThread & { ensure?(): void };
const deliveredInThisProcess = new Set<string>();

/** Read, append and dismiss box cards in the same thread as the conversation's other rows. */
export function useChatBox(
  thread: BoxThread | undefined,
  messages: ThreadMessage[],
  rows = messages,
  canFollow?: (item: BoxItem) => boolean,
) {
  const key = thread?.key;
  const threadId = thread?.threadId;
  const ensure = thread?.ensure;
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [revealed, setRevealed] = useState<{ key: string; threadId: string }>();
  const items = useMemo(() => deliveredBoxItems(messages), [messages]);
  const itemIds = JSON.stringify(items.map((item) => item.id));
  const composer = useRef<(() => void) | null>(null);

  const hide = useCallback((id: string) => {
    setDismissed((previous) => previous.has(id) ? previous : new Set([...previous, id]));
  }, []);

  useEffect(() => {
    let active = true;
    const ids = JSON.parse(itemIds) as string[];
    const stop = appBox().subscribe((item) => {
      if (isExit(item.state)) hide(item.id);
    });
    for (const id of ids) {
      void appBox().get(id).then((item) => {
        if (active && item && isExit(item.state)) hide(id);
      }).catch((error) => console.warn("could not read the box card's state", error));
    }
    return () => {
      active = false;
      stop();
    };
  }, [itemIds, hide]);

  const dismiss = useCallback((item: BoxItem) => {
    if (staysUntilDecided(item)) return;
    hide(item.id);
    dismissBoxItem(item);
  }, [hide]);

  const tap: ChatBoxTap = useCallback((box, opening = false) => {
    if (!key || !threadId) return false;
    if (box.items.length) ensure?.();
    const held = getThread(key, threadId);
    const delivery = held ? boxDeliveryRows(
      [...messages, ...held.messages.map(rehydrateMessage)],
      { ...box, items: box.items.filter((item) => !deliveredInThisProcess.has(item.id)) },
      Date.now(),
    ) : [];
    if (!delivery.length) {
      composer.current?.();
      return true;
    }
    const added = delivery.filter(({ message }) => appendMessage(key, threadId, message) !== undefined);
    if (added.length) {
      for (const { item } of added) if (!staysUntilDecided(item)) deliveredInThisProcess.add(item.id);
      if (opening) setRevealed({ key, threadId });
      void flushThreads().then(() => Promise.all(added.map(({ item }) => markBoxItemTold(item))))
        .catch((error) => console.warn("could not finish delivering box cards", error));
    }
    return true;
  }, [key, threadId, ensure, messages]);

  const visible = useMemo(() => visibleBoxRows(rows, dismissed, canFollow), [rows, dismissed, canFollow]);
  return {
    messages: visible,
    items,
    dismiss,
    tap,
    focusComposerRef: composer,
    revealLatest: revealed?.key === key && revealed?.threadId === threadId ? revealed : undefined,
  };
}

export function useReaderChatBox(
  thread: BoxThread | undefined,
  messages: ThreadMessage[],
  { boxTapRef }: ReaderBoxBinding,
  fallback?: CardActionHandler,
) {
  const chat = useChatBox(thread, messages);
  const { tap, items, dismiss } = chat;
  useLayoutEffect(() => {
    if (!boxTapRef || !thread?.threadId) return;
    boxTapRef.current = tap;
    return () => { boxTapRef.current = null; };
  }, [boxTapRef, thread?.threadId, tap]);

  const onCardAction = useCallback<CardActionHandler>((id, action) => {
    const gesture = boxCardGesture(id, action, items);
    if (!gesture) {
      fallback?.(id, action);
      return;
    }
    if (gesture.kind === "follow") followBoxIntake(gesture.item);
    else dismiss(gesture.item);
  }, [dismiss, fallback, items]);
  return { ...chat, onCardAction };
}
