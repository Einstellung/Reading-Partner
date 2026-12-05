// What the chat reads about one drawn picture: its record and, once it is done,
// its bytes as a data: URI. The shape useSyncExternalStore needs, re-read when
// pictures.json or a picture file is written (by the drawing here or by a sync
// pull), the way the dispatch ticket follows its run. A snapshot object only
// changes when what it says changes, so a row the reader scrolled past is not
// redrawn on every write.

import { onFileWritten } from "../platform/app/atomic-fs";
import { onPathChanged } from "../platform/app/appdata";
import { registerPullRoute, type PullMatcher } from "../platform/sync/pull-routes";
import { bytesToBase64 } from "../platform/std/base64";
import { watchSource } from "../platform/std/watch";
import { drawingHere, pictureState, retryPicture } from "./draw";
import {
  loadPictures,
  pictureBytesIo,
  pictureMediaType,
  PICTURES_DIR,
  PICTURES_FILE,
  type PictureRecord,
} from "./store";

export interface PictureSnapshot {
  /** False until the first read of the store has come back. */
  loaded: boolean;
  record: PictureRecord | null;
  /** The picture as a data: URI, once done and its file is on this device. */
  src: string | null;
  /** This process is drawing it now. */
  here: boolean;
}

/**
 * What the card draws. `missing` is about this device: the record or the file
 * has not arrived from the device that drew it.
 */
export type PictureView =
  | { state: "pending" }
  | { state: "done"; src: string }
  | { state: "failed" }
  | { state: "missing" };

export function pictureView(snap: PictureSnapshot, now: number): PictureView {
  if (!snap.loaded) return { state: "pending" };
  if (!snap.record) return { state: "missing" };
  const state = pictureState(snap.record, now, snap.here);
  if (state === "done") return snap.src ? { state: "done", src: snap.src } : { state: "missing" };
  return { state };
}

export interface PictureWatchPorts {
  load(): Promise<Record<string, PictureRecord>>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Calls back with an AppData path whenever one is written or removed. */
  onChange(fn: (path: string) => void): () => void;
  here(id: string): boolean;
  retry(id: string): Promise<unknown>;
}

export interface PictureWatch {
  subscribe(fn: () => void): () => void;
  snapshot(id: string): PictureSnapshot;
  /** Ask for this picture's bytes as well as its record. */
  want(id: string): void;
  retry(id: string): void;
}

const NOT_LOADED: PictureSnapshot = { loaded: false, record: null, src: null, here: false };

export function createPictureWatch(ports: PictureWatchPorts): PictureWatch {
  const wanted = new Set<string>();
  const srcs = new Map<string, string>();
  const snaps = new Map<string, PictureSnapshot>();
  let loaded = false;

  const source = watchSource({
    subscribe: (fire) =>
      ports.onChange((path) => {
        if (path === PICTURES_FILE || path.startsWith(`${PICTURES_DIR}/`)) fire();
      }),
    failure: "[pictures] reading the pictures failed",
    read: async (notify) => {
      const records = await ports.load();
      let changed = !loaded;
      loaded = true;
      for (const id of wanted) {
        const record = records[id] ?? null;
        if (record?.state === "done" && record.file && !srcs.has(record.file)) {
          try {
            const bytes = await ports.readBytes(record.file);
            srcs.set(record.file, `data:${pictureMediaType(record.file)};base64,${bytesToBase64(bytes)}`);
          } catch {
            // Not on this device yet; the pull that brings it fires a read.
          }
        }
        const src = record?.state === "done" && record.file ? (srcs.get(record.file) ?? null) : null;
        const next: PictureSnapshot = { loaded: true, record, src, here: ports.here(id) };
        const prev = snaps.get(id);
        if (
          !prev ||
          prev.src !== next.src ||
          prev.here !== next.here ||
          JSON.stringify(prev.record) !== JSON.stringify(next.record)
        ) {
          snaps.set(id, next);
          changed = true;
        }
      }
      if (changed) notify();
    },
  });

  return {
    subscribe: source.subscribe,
    snapshot: (id) => snaps.get(id) ?? NOT_LOADED,
    want(id) {
      if (wanted.has(id)) return;
      wanted.add(id);
      void source.refresh();
    },
    retry(id) {
      void ports
        .retry(id)
        .then(() => source.refresh())
        .catch((e) => console.warn(`[pictures] retrying ${id} failed`, e));
    },
  };
}

/**
 * What the chat's pictures re-read on after a pull: the records, and a picture's
 * file, which can arrive on a later pull than the record that points at it.
 */
export const PICTURES_PULL_ROUTE: PullMatcher = {
  id: "chat-pictures",
  matches: (path) => path === PICTURES_FILE || path.startsWith(`${PICTURES_DIR}/`),
};

let device: PictureWatch | null = null;

/** The watch over this device's AppData. */
export function pictureWatch(): PictureWatch {
  device ??= createPictureWatch({
    load: () => loadPictures(),
    readBytes: (path) => pictureBytesIo.readBytes(path),
    onChange: (fn) => {
      const offWrite = onFileWritten(fn);
      const offPath = onPathChanged(fn);
      const offPull = registerPullRoute({ ...PICTURES_PULL_ROUTE, onPulled: (paths) => paths.forEach(fn) });
      return () => {
        offWrite();
        offPath();
        offPull();
      };
    },
    here: drawingHere,
    retry: (id) => retryPicture(id),
  });
  return device;
}
