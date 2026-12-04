// A book's reading state off disk (book-meta.ts), for a screen that draws it:
// Today's hero on the iPad and desktop, the phone home's.

import { useEffect, useState } from "react";
import type { FileRef } from "../../../platform/app/topics";
import { readBookMeta } from "./book-meta";
import type { BookMeta } from "./file-title";

/** Undefined while it is read, and forgotten when the book changes. */
export function useBookMeta(file: FileRef | null): BookMeta | undefined {
  const [meta, setMeta] = useState<BookMeta | undefined>(undefined);
  // Off the render path, and forgotten when the book changes: a page count read
  // for the previous book must not be shown under this one's title.
  useEffect(() => {
    setMeta(undefined);
    if (!file) return;
    let cancelled = false;
    void readBookMeta(file)
      .then((m) => {
        if (!cancelled) setMeta(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file]);
  return meta;
}
