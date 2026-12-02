import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { appBox } from "../../../box";
import { isExit, type BoxItem } from "../../../box/types";
import type { CardActionHandler } from "../chat/chatParts";
import type { ThreadMessage } from "../chat/types";
import { dismissBoxItem, markBoxItemTold } from "./box-follow";
import { boxCardGesture, boxDelivery, withBoxDeliveries, type BoxDelivery } from "./box-timeline";
import type { BoxItems } from "./use-box-items";

export type ChatBoxTap = (box: BoxItems) => void;

export interface ReaderBoxBinding {
  boxTapRef?: { current: ChatBoxTap | null };
  onFollowBoxItem?: (item: BoxItem) => void;
}

interface DeliveryState {
  key: string;
  groups: BoxDelivery[];
  delivered: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
}

/** The conversation's display-only history of box cards delivered by Lumen's head. */
export function useChatBox(key: string, messages: ThreadMessage[], rows = messages) {
  const [state, setState] = useState<DeliveryState | null>(null);
  // A second tap can happen before either React or the box subscription redraws.
  const latest = useRef<DeliveryState | null>(null);
  const composer = useRef<(() => void) | null>(null);
  const active = state?.key === key ? state : null;

  const dismiss = useCallback((id: string) => {
    const before = latest.current;
    if (!before || before.key !== key || !before.delivered.has(id) || before.dismissed.has(id)) return;
    const next = { ...before, dismissed: new Set([...before.dismissed, id]) };
    latest.current = next;
    setState(next);
  }, [key]);

  useEffect(() => appBox().subscribe((item) => {
    if (isExit(item.state)) dismiss(item.id);
  }), [dismiss]);

  const tap: ChatBoxTap = useCallback((box) => {
    const current = latest.current;
    const before = current?.key === key ? current : null;
    const delivered = before?.delivered ?? new Set<string>();
    const group = boxDelivery(messages, box.items, box.titles, delivered, Date.now());
    if (!group) {
      composer.current?.();
      return;
    }
    const next: DeliveryState = {
      key,
      groups: [...(before?.groups ?? []), group],
      delivered: new Set([...delivered, ...group.items.map((item) => item.id)]),
      dismissed: before?.dismissed ?? new Set(),
    };
    latest.current = next;
    setState(next);
    for (const item of group.items) markBoxItemTold(item);
  }, [key, messages]);

  const attachedRows = useMemo(
    () => active ? withBoxDeliveries(rows, active.groups, active.delivered, active.dismissed) : rows,
    [active, rows],
  );
  const attachedItems = useMemo(
    () => active?.groups.flatMap((group) => group.items.filter((item) => !active.dismissed.has(item.id))) ?? [],
    [active],
  );
  return {
    messages: attachedRows,
    items: attachedItems,
    dismiss,
    tap,
    focusComposerRef: composer,
    revealLatest: active ? active.groups[active.groups.length - 1] : undefined,
  };
}

export function useReaderChatBox(
  key: string,
  messages: ThreadMessage[],
  { boxTapRef, onFollowBoxItem }: ReaderBoxBinding,
  fallback?: CardActionHandler,
) {
  const chat = useChatBox(key, messages);
  const { tap, items, dismiss } = chat;
  useLayoutEffect(() => {
    if (!boxTapRef || !key) return;
    boxTapRef.current = tap;
    return () => { boxTapRef.current = null; };
  }, [boxTapRef, key, tap]);

  const onCardAction = useCallback<CardActionHandler>((id, action) => {
    const gesture = boxCardGesture(id, action, items);
    if (!gesture) {
      fallback?.(id, action);
      return;
    }
    if (gesture.kind === "follow") onFollowBoxItem?.(gesture.item);
    else {
      dismiss(gesture.item.id);
      dismissBoxItem(gesture.item);
    }
  }, [dismiss, fallback, items, onFollowBoxItem]);
  return { ...chat, onCardAction };
}
