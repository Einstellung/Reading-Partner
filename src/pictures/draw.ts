// Drawing one picture in the background (docs/73 图片 for the image call).
//
// The tool writes the pending record and hands the drawing here without
// waiting for it: an image takes ten seconds to a minute, and the turn goes on
// meanwhile. Nothing here is tied to a conversation being on screen, so closing
// it does not stop a drawing. A process that dies mid-draw leaves the record
// pending; pictureState reads one that old as failed, which offers the retry.

import { generateImage, type GeneratedImage } from "../ai/image-generation";
import type { ModelCallContext } from "../ai/model-usage";
import { loadPictures, putPicture, savePictureFile, type PictureRecord } from "./store";

// Past the image call's own two-minute timeout and the save after it: a record
// pending longer than this has no drawing behind it on any device.
export const PICTURE_STALE_MS = 5 * 60 * 1000;

export interface DrawPorts {
  generate(prompt: string, spend: ModelCallContext): Promise<GeneratedImage>;
  save(bytes: Uint8Array, mediaType: string): Promise<{ hash: string; file: string }>;
  put(id: string, record: PictureRecord): Promise<void>;
  get(id: string): Promise<PictureRecord | null>;
  now(): number;
}

export const liveDrawPorts: DrawPorts = {
  generate: (prompt, spend) => generateImage(prompt, spend),
  save: (bytes, mediaType) => savePictureFile(bytes, mediaType),
  put: (id, record) => putPicture(id, record),
  get: async (id) => (await loadPictures())[id] ?? null,
  now: () => Date.now(),
};

// The drawings this process is running, by picture id.
const drawing = new Map<string, Promise<void>>();

/** Whether this process is drawing the picture now. */
export function drawingHere(id: string): boolean {
  return drawing.has(id);
}

/** What the reader is shown for a record: a pending one nobody can still be drawing reads as failed. */
export function pictureState(
  record: Pick<PictureRecord, "state" | "since">,
  now: number,
  here: boolean,
): PictureRecord["state"] {
  if (record.state !== "pending" || here) return record.state;
  return now - record.since > PICTURE_STALE_MS ? "failed" : "pending";
}

async function draw(id: string, pending: PictureRecord, ports: DrawPorts): Promise<void> {
  const spend: ModelCallContext = { caller: "chat-picture", ...(pending.bookId ? { bookId: pending.bookId } : {}) };
  const got = await ports.generate(pending.prompt, spend);
  if (!got.ok) {
    await ports.put(id, { ...pending, state: "failed", reason: got.reason });
    return;
  }
  try {
    const { hash, file } = await ports.save(got.bytes, got.mediaType);
    const { reason: _reason, ...rest } = pending;
    await ports.put(id, { ...rest, state: "done", hash, file });
  } catch (e) {
    await ports.put(id, { ...pending, state: "failed", reason: e instanceof Error ? e.message : String(e) });
  }
}

function run(id: string, pending: PictureRecord, ports: DrawPorts): Promise<void> {
  const job = draw(id, pending, ports)
    .catch((e) => console.warn(`[pictures] drawing ${id} failed`, e))
    .finally(() => drawing.delete(id));
  drawing.set(id, job);
  return job;
}

/**
 * Start drawing a new picture: the pending record is on disk when this
 * returns, and the drawing that settles it is `done`, not awaited by the tool.
 */
export async function startPicture(
  id: string,
  input: Pick<PictureRecord, "prompt" | "caption" | "bookId" | "threadId">,
  ports: DrawPorts = liveDrawPorts,
): Promise<{ done: Promise<void> }> {
  const pending: PictureRecord = { ...input, state: "pending", since: ports.now() };
  await ports.put(id, pending);
  return { done: run(id, pending, ports) };
}

/**
 * Draw a failed picture again, with the prompt it was asked for. Nothing happens
 * to one that is done or still being drawn somewhere.
 */
export async function retryPicture(id: string, ports: DrawPorts = liveDrawPorts): Promise<{ done: Promise<void> } | null> {
  if (drawingHere(id)) return null;
  const record = await ports.get(id);
  if (!record || pictureState(record, ports.now(), false) !== "failed") return null;
  const { reason: _reason, hash: _hash, file: _file, ...rest } = record;
  const pending: PictureRecord = { ...rest, state: "pending", since: ports.now() };
  await ports.put(id, pending);
  return { done: run(id, pending, ports) };
}
