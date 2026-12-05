import { appData } from "../platform/app/appdata";
import { contentHash } from "../platform/app/content-hash";
import { isVisualSnapshot } from "./body";
import type { PrecheckResult, VisualSnapshotRef } from "./contract";

const DIR = "visuals";
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10];

type SnapshotIo = Pick<typeof appData, "exists" | "mkdirp" | "writeBytes" | "rename" | "remove">;
const writing = new Map<string, Promise<void>>();

/** Keep the first frame as an immutable, content-addressed PNG. */
export async function saveVisualSnapshot(
  { bytes, width, height }: NonNullable<PrecheckResult["snapshot"]>,
  io: SnapshotIo = appData,
): Promise<VisualSnapshotRef> {
  if (!PNG_HEADER.every((byte, index) => bytes[index] === byte)) throw new Error("The first frame was not a PNG.");
  const hash = await contentHash(bytes);
  const snapshot = { hash, width, height };
  if (!isVisualSnapshot(snapshot)) throw new Error("The first frame has an invalid size.");
  const file = `${DIR}/${hash}.png`;
  const pending = writing.get(file) ?? writeOnce();
  writing.set(file, pending);
  try {
    await pending;
  } finally {
    if (writing.get(file) === pending) writing.delete(file);
  }
  return snapshot;

  async function writeOnce(): Promise<void> {
    if (await io.exists(file)) return;
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    await io.mkdirp(DIR);
    try {
      await io.writeBytes(temporary, bytes);
      if (await io.exists(file)) await io.remove(temporary);
      else await io.rename(temporary, file);
    } catch (error) {
      await io.remove(temporary).catch(() => {});
      throw error;
    }
  }
}
