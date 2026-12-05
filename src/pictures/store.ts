// The pictures the companion drew in a conversation: pictures.json, one record
// per picture, and the bytes it points at, one file each under pictures/.
//
// The conversation keeps only the call's receipt, which names the picture by
// id (pictures/tool.ts); where the drawing has got to is here, because it lands
// a minute after the turn that asked for it is over and the thread file is not
// something a background write should be reaching into. The bytes are named for
// their own hash, written once and never revised, so they travel on the data
// channel like the meals pictures and two devices never conflict over one
// (palace kinds.ts `chat-pictures`, `chat-picture`).

import { appData } from "../platform/app/appdata";
import { contentHash } from "../platform/app/content-hash";
import { appGuardedFileIo, readGuardedFile, type GuardedFileIo } from "../platform/app/guarded-file";
import { isObject } from "../platform/std/json";
import { shrinkDrawnPicture, webviewPictureResizer, type PictureResizer } from "../ai/picture-shrink";

export const PICTURES_FILE = "pictures.json";
export const PICTURES_DIR = "pictures";

/**
 * One picture. `pending` while it is being drawn, from `since`; `done` once its
 * bytes are kept at `file`, named for `hash`; `failed` with the reason, which
 * the reader can answer with a retry.
 */
export interface PictureRecord {
  prompt: string;
  caption: string;
  state: "pending" | "done" | "failed";
  since: number;
  hash?: string;
  file?: string;
  reason?: string;
  bookId?: string;
  threadId?: string;
}

export interface PicturesFile {
  pictures: Record<string, PictureRecord>;
}

export type PicturesIo = GuardedFileIo<PicturesFile>;
export const picturesIo: PicturesIo = appGuardedFileIo();

/** The byte half: where a picture's file is put and read back. */
export interface PictureBytesIo {
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  mkdirp(path: string): Promise<void>;
}
export const pictureBytesIo: PictureBytesIo = appData;

export function picturePath(hash: string, mediaType: string): string {
  const ext = mediaType === "image/png" ? "png" : mediaType === "image/webp" ? "webp" : "jpg";
  return `${PICTURES_DIR}/${hash}.${ext}`;
}

export function pictureMediaType(path: string): string {
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/** A fresh picture id. */
export function newPictureId(): string {
  return `p-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function parsePicturesFile(raw: unknown): PicturesFile | null {
  if (!isObject(raw)) return null;
  const pictures = isObject(raw.pictures) ? (raw.pictures as Record<string, PictureRecord>) : {};
  return { pictures };
}

/** Every picture this device knows of. A file that will not read raises rather than reading as empty. */
export async function loadPictures(io: PicturesIo = picturesIo): Promise<Record<string, PictureRecord>> {
  return (await readGuardedFile(io, PICTURES_FILE, parsePicturesFile))?.pictures ?? {};
}

// One write at a time: the tool's pending record and a drawing landing a moment
// later are two read-modify-writes of the same file.
let chain: Promise<unknown> = Promise.resolve();

/** Set one picture's record, leaving every other as it is on disk. */
export function putPicture(id: string, record: PictureRecord, io: PicturesIo = picturesIo): Promise<void> {
  const next = chain.then(async () => {
    const pictures = await loadPictures(io);
    await io.write(PICTURES_FILE, JSON.stringify({ pictures: { ...pictures, [id]: record } }, null, 2));
  });
  chain = next.catch(() => {});
  return next;
}

/**
 * Keep a drawn picture's bytes: shrunk to a JPEG first (ai/picture-shrink.ts),
 * then named for the hash of what is kept.
 */
export async function savePictureFile(
  bytes: Uint8Array,
  mediaType: string,
  io: PictureBytesIo = pictureBytesIo,
  resizer: PictureResizer = webviewPictureResizer,
): Promise<{ hash: string; file: string }> {
  const kept = await shrinkDrawnPicture(bytes, mediaType, resizer);
  const hash = await contentHash(kept.bytes);
  const file = picturePath(hash, kept.mediaType);
  await io.mkdirp(PICTURES_DIR);
  await io.writeBytes(file, kept.bytes);
  return { hash, file };
}
