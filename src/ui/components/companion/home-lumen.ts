// Lumen on Today (the home's hero), minus React: on the home page he leaves the
// top row and peeks out from behind the cover of the book being read, with a
// bubble saying where the reader left off: what the last discussion was about
// and the page they are on. While a call or his conversation is up, and off the
// home page, he stands at the top.
//
// The hero owns the two places he is drawn into (its layout decides where they
// are); LumenTop owns him, the box and the call, and draws into them.

import { useCallback, useEffect, useMemo, useState } from "react";
import { t, useLocale } from "../../../i18n";
import { onFileWritten } from "../../../platform/app/atomic-fs";
import { getViewState, STATE_FILE } from "../../../platform/app/storage";
import { onThreadMessage, threadFileName } from "../../../platform/app/threads";
import { RECAP_TTL_MS, recapFile, type Recap } from "../../../reading/session/recap";
import { readRecap } from "../../../reading/session/recap-live";

/** Where the hero puts him and his bubble. */
export interface HomeLumenSlots {
  lumen: HTMLElement;
  bubble: HTMLElement;
}

/** Where tapping the bubble goes: the book at the page, with the conversation the topic came from. */
export interface HomeRecapTarget {
  bookId: string;
  page: number;
  threadId: string | null;
}

export interface HomeBubble extends HomeRecapTarget {
  line: string;
}

/**
 * The bubble's line, filled in by the program: the model's topic phrase when
 * there is a current one, the page from the reading state. No page, no bubble.
 */
export function homeBubble(bookId: string | null, page: number | null, recap: Recap | null): HomeBubble | null {
  if (!bookId || page === null || !Number.isInteger(page) || page < 1) return null;
  if (recap?.bookId === bookId) {
    return { bookId, page, threadId: recap.threadId, line: t("shell.today.recap", { topic: recap.topic, page }) };
  }
  return { bookId, page, threadId: null, line: t("shell.today.recapPage", { page }) };
}

/**
 * The hero book's saved recap and the page it is open at. This hook only
 * reads; the recap is written by the reader's background check (recap-live.ts).
 */
export function useHomeRecap(bookId: string | null): { recap: Recap | null; page: number | null } {
  const locale = useLocale();
  const [saved, setSaved] = useState<{ recap: Recap; locale: typeof locale } | null>(null);
  const [page, setPage] = useState<{ bookId: string; page: number } | null>(null);

  useEffect(() => {
    if (!bookId) {
      setSaved(null);
      setPage(null);
      return;
    }
    let revision = 0;
    let pageRevision = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const request = ++revision;
      void readRecap(bookId, locale)
        .catch(() => null)
        .then((recap) => {
          if (request !== revision) return;
          clearTimeout(expiry);
          setSaved(recap ? { recap, locale } : null);
          if (recap) expiry = setTimeout(() => setSaved(null), recap.createdAt + RECAP_TTL_MS - Date.now());
        });
    };
    const refreshPage = () => {
      const request = ++pageRevision;
      void getViewState(bookId)
        .catch(() => null)
        .then((state) => {
          if (request === pageRevision) setPage(state ? { bookId, page: state.pageIndex + 1 } : null);
        });
    };
    const stopFile = onFileWritten((path) => {
      if (path === recapFile(bookId) || path === threadFileName(bookId)) refresh();
      if (path === STATE_FILE) refreshPage();
    });
    const stopThread = onThreadMessage(({ key, threadId }) => {
      if (key !== bookId) return;
      setSaved((value) => value?.recap.threadId === threadId ? null : value);
      refresh();
    });
    refresh();
    refreshPage();
    return () => {
      revision++;
      pageRevision++;
      clearTimeout(expiry);
      stopFile();
      stopThread();
    };
  }, [bookId, locale]);

  return {
    recap: saved?.recap.bookId === bookId && saved.locale === locale ? saved.recap : null,
    page: page?.bookId === bookId ? page.page : null,
  };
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
