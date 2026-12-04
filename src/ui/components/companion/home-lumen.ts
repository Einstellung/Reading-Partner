// Lumen on Today (the home's hero), minus React: on the home page he leaves the
// top row and peeks out from behind the cover of the book being read, with an
// open reading question or the newest box card in a speech bubble. While a
// call or his conversation is up, and off the home page, he stands at the top.
//
// The hero owns the two places he is drawn into (its layout decides where they
// are); LumenTop owns him, the box and the call, and draws into them.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "../../../i18n";
import { onFileWritten } from "../../../platform/app/atomic-fs";
import { onThreadMessage, threadFileName } from "../../../platform/app/threads";
import { OPEN_DOUBT_TTL_MS, openDoubtFile, type OpenDoubt } from "../../../reading/session/open-doubt";
import { readOpenDoubt } from "../../../reading/session/open-doubt-live";
import type { BoxItem } from "../../../box/types";
import { boxCover } from "./box-cards";

/** Where the hero puts him and his bubble. */
export interface HomeLumenSlots {
  lumen: HTMLElement;
  bubble: HTMLElement;
}

/** The bubble's line: the question on the newest card in the box; none with an empty box. */
export function homeBubbleLine(items: readonly BoxItem[]): string | null {
  let newest: BoxItem | null = null;
  for (const item of items) if (!newest || item.createdAt > newest.createdAt) newest = item;
  return newest ? boxCover(newest) : null;
}

export type HomeBubble =
  | { kind: "doubt"; line: string; doubt: OpenDoubt }
  | { kind: "box"; line: string };

export function homeBubble(
  doubt: OpenDoubt | null,
  items: readonly BoxItem[],
): HomeBubble | null {
  if (doubt) return { kind: "doubt", line: doubt.line, doubt };
  const line = homeBubbleLine(items);
  return line === null ? null : { kind: "box", line };
}

/** Read and revalidate the hero's saved line. This hook never starts a check. */
export function useHomeOpenDoubt(bookId: string | null): OpenDoubt | null {
  const locale = useLocale();
  const [saved, setSaved] = useState<{ doubt: OpenDoubt; locale: typeof locale } | null>(null);

  useEffect(() => {
    if (!bookId) {
      setSaved(null);
      return;
    }
    let revision = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const request = ++revision;
      void readOpenDoubt(bookId, locale)
        .catch(() => null)
        .then((doubt) => {
          if (request !== revision) return;
          clearTimeout(expiry);
          setSaved(doubt ? { doubt, locale } : null);
          if (doubt) expiry = setTimeout(() => setSaved(null), doubt.createdAt + OPEN_DOUBT_TTL_MS - Date.now());
        });
    };
    const stopFile = onFileWritten((path) => {
      if (path === openDoubtFile(bookId) || path === threadFileName(bookId)) refresh();
    });
    const stopThread = onThreadMessage(({ key, threadId }) => {
      if (key !== bookId) return;
      setSaved((value) => value?.doubt.threadId === threadId ? null : value);
      refresh();
    });
    refresh();
    return () => {
      revision++;
      clearTimeout(expiry);
      stopFile();
      stopThread();
    };
  }, [bookId, locale]);

  return saved?.doubt.bookId === bookId && saved.locale === locale ? saved.doubt : null;
}

/**
 * Whether he stands in the hero rather than at the top centre: the hero is on
 * screen, and nothing he does at the top is going on. A call (the circle as
 * designed), his conversation at the door and the phone call's conversation all
 * put him back at the top, so he is never drawn twice.
 */
export function lumenAtHome(state: { slots: boolean; live: boolean; doorOpen: boolean; callChatOpen: boolean }): boolean {
  return state.slots && !state.live && !state.doorOpen && !state.callChatOpen;
}

/** The hero's two slots as callback refs, and both elements once both are mounted. */
export function useHomeLumenSlots(): {
  slots: HomeLumenSlots | null;
  lumenRef: (el: HTMLElement | null) => void;
  bubbleRef: (el: HTMLElement | null) => void;
} {
  const [lumen, setLumen] = useState<HTMLElement | null>(null);
  const [bubble, setBubble] = useState<HTMLElement | null>(null);
  const lumenRef = useCallback((el: HTMLElement | null) => setLumen(el), []);
  const bubbleRef = useCallback((el: HTMLElement | null) => setBubble(el), []);
  const slots = useMemo(() => (lumen && bubble ? { lumen, bubble } : null), [lumen, bubble]);
  return { slots, lumenRef, bubbleRef };
}
