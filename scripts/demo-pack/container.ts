// The pack's payload format, shared by the packer (bun) and the page's runtime
// (browser): [u32 LE index length][index JSON][bytes...], the index a list of
// [name, offset, length] into the bytes after it. Each container is gzipped and
// base64'd into a <script type="text/plain"> of the page.

export interface Entry {
  name: string;
  bytes: Uint8Array;
}

export function packContainer(entries: Entry[]): Uint8Array {
  const index: [string, number, number][] = [];
  let offset = 0;
  for (const e of entries) {
    index.push([e.name, offset, e.bytes.length]);
    offset += e.bytes.length;
  }
  const head = new TextEncoder().encode(JSON.stringify(index));
  const out = new Uint8Array(4 + head.length + offset);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const e of entries) {
    out.set(e.bytes, at);
    at += e.bytes.length;
  }
  return out;
}

export function unpackContainer(all: Uint8Array): Map<string, Uint8Array> {
  const n = new DataView(all.buffer, all.byteOffset, all.byteLength).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as [string, number, number][];
  const base = 4 + n;
  const out = new Map<string, Uint8Array>();
  for (const [name, off, len] of index) out.set(name, all.subarray(base + off, base + off + len));
  return out;
}

const MIME: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  wasm: "application/wasm",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  gif: "image/gif",
  pdf: "application/pdf",
  epub: "application/epub+zip",
  txt: "text/plain",
  html: "text/html",
};

/** Content type for a served path, by extension. */
export function mimeOf(path: string): string {
  const ext = path.split(/[?#]/)[0].split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

/**
 * Vite-hashed font files the browser never fetches: an @font-face lists woff2
 * first, so a .woff or .ttf whose family also ships as .woff2 is dead weight.
 * "/assets/KaTeX_Main-Bold-Jm3AIy58.woff" goes when "/assets/KaTeX_Main-Bold-<any>.woff2" exists.
 */
export function unusedFontFallbacks(paths: Iterable<string>): Set<string> {
  const family = (p: string) => p.replace(/-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/, "");
  const list = [...paths];
  const withWoff2 = new Set(list.filter((p) => p.endsWith(".woff2")).map(family));
  return new Set(list.filter((p) => /\.(woff|ttf|otf)$/.test(p) && withWoff2.has(family(p))));
}
