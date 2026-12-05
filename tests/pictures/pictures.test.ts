// draw_picture (src/pictures): the tool is mounted only where the device can
// draw, places a pending picture and returns at once, the drawing settles the
// record done or failed in the background, a failed one can be drawn again, and
// the bytes are kept by their hash. No model and no image endpoint is called.

import { expect, test } from "bun:test";
import { buildDrawPictureTool, DRAW_PICTURE_TOOL, liveDrawPictureTools } from "../../src/pictures/tool";
import {
  drawingHere,
  PICTURE_STALE_MS,
  pictureState,
  retryPicture,
  startPicture,
  type DrawPorts,
} from "../../src/pictures/draw";
import {
  loadPictures,
  PICTURES_FILE,
  putPicture,
  savePictureFile,
  type PictureRecord,
  type PicturesIo,
} from "../../src/pictures/store";
import { createPictureWatch, pictureView, type PictureSnapshot } from "../../src/pictures/watch";
import { contentHash } from "../../src/platform/app/content-hash";
import { messageToParts } from "../../src/ui/components/chat/chatParts";
import type { GeneratedImage } from "../../src/ai/image-generation";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function memoryPorts(generate: () => Promise<GeneratedImage>, now = () => 1000) {
  const records = new Map<string, PictureRecord>();
  const puts: PictureRecord["state"][] = [];
  const ports: DrawPorts = {
    generate: () => generate(),
    save: async () => ({ hash: "h".repeat(32), file: `pictures/${"h".repeat(32)}.jpg` }),
    put: async (id, record) => {
      records.set(id, record);
      puts.push(record.state);
    },
    get: async (id) => records.get(id) ?? null,
    now,
  };
  return { ports, records, puts };
}

const drawn: GeneratedImage = { ok: true, bytes: PNG, mediaType: "image/png", provider: "openai", model: "gpt-image-2" };

test("the tool is offered only where the device can draw", async () => {
  expect(await liveDrawPictureTools({ ready: async () => false })).toEqual([]);
  expect(await liveDrawPictureTools({ ready: async () => Promise.reject(new Error("no key")) })).toEqual([]);
  const tools = await liveDrawPictureTools({ ready: async () => true, bookId: "b" });
  expect(tools.map((t) => t.name)).toEqual([DRAW_PICTURE_TOOL]);
});

test("the tool returns at once with a receipt naming the picture", async () => {
  const started: { prompt: string; caption: string }[] = [];
  const tool = buildDrawPictureTool({
    start: async (input) => {
      started.push(input);
      return "p-1";
    },
  });
  expect(tool.effect).toBe("write");
  const out = await tool.execute({ prompt: "  a ladder of abstraction ", caption: " The ladder " });
  expect(started).toEqual([{ prompt: "a ladder of abstraction", caption: "The ladder" }]);
  expect(typeof out === "string" ? null : out.receipt).toEqual({
    label: "Drew a picture",
    summary: "The ladder",
    link: { kind: "picture", id: "p-1" },
  });
  await expect(tool.execute({ prompt: " " })).rejects.toThrow();
});

test("a picture is placed pending and settles done in the background", async () => {
  let land!: (g: GeneratedImage) => void;
  const { ports, records, puts } = memoryPorts(() => new Promise((r) => (land = r)));
  const { done } = await startPicture("p-1", { prompt: "x", caption: "c", bookId: "b" }, ports);
  expect(records.get("p-1")?.state).toBe("pending");
  expect(drawingHere("p-1")).toBe(true);
  land(drawn);
  await done;
  expect(puts).toEqual(["pending", "done"]);
  expect(records.get("p-1")).toMatchObject({ state: "done", hash: "h".repeat(32), caption: "c", bookId: "b" });
  expect(drawingHere("p-1")).toBe(false);
});

test("a drawing that fails is recorded failed, and a retry draws it again", async () => {
  let answer: GeneratedImage = { ok: false, unavailable: false, reason: "the image endpoint answered 500" };
  const { ports, records, puts } = memoryPorts(async () => answer);
  await (await startPicture("p-2", { prompt: "x", caption: "" }, ports)).done;
  expect(records.get("p-2")).toMatchObject({ state: "failed", reason: "the image endpoint answered 500" });

  answer = drawn;
  const again = await retryPicture("p-2", ports);
  await again?.done;
  expect(puts).toEqual(["pending", "failed", "pending", "done"]);
  expect(records.get("p-2")?.reason).toBeUndefined();
  // Nothing to retry on one that is done.
  expect(await retryPicture("p-2", ports)).toBeNull();
});

test("a save that throws leaves the picture failed", async () => {
  const { ports, records } = memoryPorts(async () => drawn);
  ports.save = async () => {
    throw new Error("disk full");
  };
  await (await startPicture("p-3", { prompt: "x", caption: "" }, ports)).done;
  expect(records.get("p-3")).toMatchObject({ state: "failed", reason: "disk full" });
});

test("a pending picture nobody can still be drawing reads as failed, and can be retried", async () => {
  const pending = { state: "pending" as const, since: 0 };
  expect(pictureState(pending, PICTURE_STALE_MS - 1, false)).toBe("pending");
  expect(pictureState(pending, PICTURE_STALE_MS + 1, false)).toBe("failed");
  expect(pictureState(pending, PICTURE_STALE_MS + 1, true)).toBe("pending");

  const { ports, records } = memoryPorts(async () => drawn, () => PICTURE_STALE_MS + 10);
  records.set("p-4", { prompt: "x", caption: "", state: "pending", since: 0 });
  await (await retryPicture("p-4", ports))?.done;
  expect(records.get("p-4")?.state).toBe("done");
});

test("the bytes are kept under their own hash", async () => {
  const written = new Map<string, Uint8Array>();
  const io = {
    readBytes: async (p: string) => written.get(p)!,
    writeBytes: async (p: string, b: Uint8Array) => void written.set(p, b),
    mkdirp: async () => {},
  };
  // A host that cannot decode keeps the provider's bytes as sent.
  const failing = { open: async () => Promise.reject(new Error("no canvas")) };
  const kept = await savePictureFile(PNG, "image/png", io, failing);
  expect(kept.file).toBe(`pictures/${await contentHash(PNG)}.png`);
  expect(written.get(kept.file)).toEqual(PNG);
});

function memoryJson(): PicturesIo & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: async (file, validate) => {
      const raw = files.get(file);
      if (raw === undefined) return { status: "missing" };
      const value = validate(JSON.parse(raw));
      return value ? { status: "ok", value } : { status: "corrupt", savedAs: null };
    },
    write: async (file, contents) => void files.set(file, contents),
    quarantine: async () => null,
    reportCorrupt: () => {},
  };
}

test("putting one record keeps the others", async () => {
  const io = memoryJson();
  const a: PictureRecord = { prompt: "a", caption: "", state: "pending", since: 1 };
  await Promise.all([putPicture("a", a, io), putPicture("b", { ...a, prompt: "b" }, io)]);
  await putPicture("a", { ...a, state: "done", file: "pictures/x.jpg" }, io);
  const all = await loadPictures(io);
  expect(Object.keys(all).sort()).toEqual(["a", "b"]);
  expect(all.a?.state).toBe("done");
  expect(io.files.has(PICTURES_FILE)).toBe(true);
});

test("the receipt of a draw_picture call becomes a picture part beside the reply", () => {
  const parts = messageToParts({
    role: "ai",
    text: "Here is the idea.",
    ts: 1,
    parts: [
      { type: "text", text: "Here is the idea." },
      {
        type: "tool-trace",
        tools: [
          {
            name: DRAW_PICTURE_TOOL,
            label: "Drawing a picture",
            state: "done",
            receipt: { label: "Drew a picture", summary: "The ladder", link: { kind: "picture", id: "p-9" } },
          },
        ],
      },
    ],
  });
  expect(parts.map((p) => p.type)).toEqual(["text", "picture", "tool-trace"]);
  expect(parts[1]).toEqual({ type: "picture", pictureId: "p-9", caption: "The ladder" });
});

test("what the card draws follows the record and the file", () => {
  const base: PictureSnapshot = { loaded: true, record: null, src: null, here: false };
  const done: PictureRecord = { prompt: "x", caption: "", state: "done", since: 0, file: "pictures/a.jpg" };
  expect(pictureView({ ...base, loaded: false }, 0).state).toBe("pending");
  expect(pictureView(base, 0).state).toBe("missing");
  expect(pictureView({ ...base, record: done }, 0).state).toBe("missing");
  expect(pictureView({ ...base, record: done, src: "data:x" }, 0)).toEqual({ state: "done", src: "data:x" });
});

test("the watch reads the record and the bytes, and re-reads on a write", async () => {
  let records: Record<string, PictureRecord> = {
    p: { prompt: "x", caption: "", state: "pending", since: 0 },
  };
  let fire: (path: string) => void = () => {};
  const watch = createPictureWatch({
    load: async () => records,
    readBytes: async () => PNG,
    onChange: (fn) => {
      fire = fn;
      return () => {};
    },
    here: () => true,
    retry: async () => {},
  });
  let notified = 0;
  const off = watch.subscribe(() => notified++);
  watch.want("p");
  await new Promise((r) => setTimeout(r, 0));
  expect(watch.snapshot("p").record?.state).toBe("pending");
  const before = watch.snapshot("p");

  records = { p: { ...records.p!, state: "done", file: "pictures/a.png" } };
  fire("pictures/a.png");
  fire(PICTURES_FILE);
  await new Promise((r) => setTimeout(r, 0));
  const after = watch.snapshot("p");
  expect(after).not.toBe(before);
  expect(after.src?.startsWith("data:image/png;base64,")).toBe(true);
  // An unrelated write changes nothing.
  fire("library.json");
  await new Promise((r) => setTimeout(r, 0));
  expect(watch.snapshot("p")).toBe(after);
  expect(notified).toBeGreaterThan(0);
  off();
});
