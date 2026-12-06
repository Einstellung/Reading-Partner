// The release notes the update dialog shows (docs/76): the running version,
// then what GitHub lists between it and the downloaded one. Fetched each time
// the dialog opens; the parsing and the range are in platform/app/release-notes.

import { useEffect, useState } from "react";
import { fetchReleaseNotes, type ReleaseNotes } from "../../../platform/app/release-notes";
import { readAppVersion } from "../../../platform/app/version";

export type ReleaseNotesState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; notes: ReleaseNotes };

export function useReleaseNotes(open: boolean, next: string): { current: string | null; notes: ReleaseNotesState } {
  const [current, setCurrent] = useState<string | null>(null);
  const [notes, setNotes] = useState<ReleaseNotesState>({ kind: "loading" });

  useEffect(() => {
    if (!open) return;
    let live = true;
    setNotes({ kind: "loading" });
    void (async () => {
      const running = await readAppVersion();
      if (!live) return;
      setCurrent(running);
      try {
        const loaded = await fetchReleaseNotes(running, next);
        if (live) setNotes({ kind: "loaded", notes: loaded });
      } catch (e) {
        console.warn("release notes could not be loaded", e);
        if (live) setNotes({ kind: "failed" });
      }
    })();
    return () => {
      live = false;
    };
  }, [open, next]);

  return { current, notes };
}
