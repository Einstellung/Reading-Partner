import { useEffect, useSyncExternalStore } from "react";
import {
  bookPrep,
  type BookPrepService,
  type BookPrepStatus,
} from "../../../reading/session/book-prep";

/**
 * Subscribe a reader bar or entry button to a book's unified Lesson/Audiobook
 * background preparation readiness state.
 */
export function useBookPrepStatus(
  bookId: string | null,
  bookTitle: string,
  bypassed = false,
  service: BookPrepService = bookPrep,
): BookPrepStatus {
  const snap = useSyncExternalStore(
    service.subscribe,
    service.getSnapshot,
    service.getSnapshot,
  );

  useEffect(() => {
    if (!bookId || bypassed) return;
    void service.hydrateBook(bookId, bookTitle);
  }, [bookId, bookTitle, bypassed, service]);

  if (bypassed || !bookId) return "ready";
  return snap.records[bookId]?.status ?? "idle";
}
