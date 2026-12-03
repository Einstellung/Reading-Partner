// The open items this device shows (box-cards.ts cardsHere), kept current: the
// count on the badge and the cards in the companion's conversation are both read off
// this. `appBox()` caches nothing, so the list is read twice over: the store's
// own subscribe covers a write made in this process, and the sync tick covers
// an item that arrived from the other device.
//
// The names of the books the items came from are looked up alongside, the
// shelf's own name or the file name cleaned up where the entry never got one.

import { useEffect, useMemo, useState } from "react";

import { UNSEEN, appBox } from "../../../box";
import type { BoxCardContext } from "../../../box/card-context";
import type { BoxItem } from "../../../box/types";
import { getLibraryEntry } from "../../../platform/app/library";
import { TICK_MS } from "../../../platform/sync";
import { readIntake } from "../../../reading/ingest/topic-intake";
import { displayFileTitle } from "../shelf/file-title";
import { bookIdsIn, cardsHere } from "./box-cards";
import { loadBoxCardContext } from "./box-context";
import { shownBoxItems } from "./box-jump";
import { useExperiment } from "../common/use-experiment";

// Whether this device has the intake a box item stands for.
const hasIntakeHere = (intakeId: string) => readIntake(intakeId).then((intake) => intake !== null);

export interface BoxItems {
  items: BoxItem[];
  /** Book id → the shelf's name for it. */
  titles: Record<string, string>;
  contexts: Readonly<Record<string, BoxCardContext>>;
}

export function useBoxItems(): BoxItems {
  const [state, setState] = useState<BoxItems>({ items: [], titles: {}, contexts: {} });
  useEffect(() => {
    let alive = true;
    const named = new Map<string, string>();
    const contexts = new Map<string, Promise<BoxCardContext>>();
    let last = "";
    const read = () => {
      void appBox()
        .open(UNSEEN)
        .then((open) => cardsHere(open, hasIntakeHere))
        .then(async (items) => {
          for (const bookId of bookIdsIn(items)) {
            if (named.has(bookId)) continue;
            const entry = await getLibraryEntry(bookId).catch(() => null);
            if (entry) named.set(bookId, entry.title || displayFileTitle(entry.originalFilename));
          }
          if (!alive) return;
          // The tick reads the same list most of the time; an unchanged one
          // is not a new render of the conversation it is drawn in.
          const signature = `${items.map((item) => `${item.id}@${item.revision}`).join(",")}|${named.size}`;
          if (signature === last) return;
          last = signature;
          const entries = await Promise.all(items.map(async (item) => {
            const bookTitle = item.origin.place === "book" ? named.get(item.origin.bookId) : undefined;
            let context = contexts.get(item.id);
            if (!context) {
              context = loadBoxCardContext(item, bookTitle);
              contexts.set(item.id, context);
            }
            return [item.id, await context] as const;
          }));
          if (!alive || last !== signature) return;
          setState({ items, titles: Object.fromEntries(named), contexts: Object.fromEntries(entries) });
        })
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, TICK_MS);
    const stop = appBox().subscribe(read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      stop();
    };
  }, []);
  // Filtered at the end rather than in the read: a flip redraws at once, and
  // nothing is written back.
  const meals = useExperiment("meals");
  return useMemo(
    () => ({ ...state, items: shownBoxItems(state.items, { meals }) }),
    [state, meals],
  );
}
