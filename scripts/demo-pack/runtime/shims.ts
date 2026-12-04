// What the app sees in place of a server: fetch, XHR, workers, storage and
// asset URLs answered from the pack's blobs. Installed in the frame before the
// app's script runs; nothing here touches the app's own code.

import { mimeOf } from "../container";
import { packedPath } from "./urls";
import { toClassic } from "./worker-source";

export interface Packed {
  /** Served path ("/assets/x.wasm") to blob: URL. */
  urls: Map<string, string>;
  /** Served path to its bytes, for worker sources and workers' fetches. */
  bytes: (path: string) => Uint8Array | undefined;
}

class MemoryStorage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.items.has(String(k)) ? this.items.get(String(k))! : null;
  }
  setItem(k: string, v: string) {
    this.items.set(String(k), String(v));
  }
  removeItem(k: string) {
    this.items.delete(String(k));
  }
  clear() {
    this.items.clear();
  }
}

/**
 * Each frame gets its own storage that dies with it: every frame of a file://
 * page shares one localStorage, so Before would read After's settings, and
 * "back to home" (a reload) would come back to wherever the last run left off.
 */
function installStorage(win: typeof window) {
  for (const name of ["localStorage", "sessionStorage"]) {
    const store = new MemoryStorage();
    Object.defineProperty(win, name, { configurable: true, get: () => store });
  }
}

const urlString = (input: unknown): string | null => {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (input && typeof input === "object" && "url" in input && typeof (input as Request).url === "string") return (input as Request).url;
  return null;
};

/**
 * Runs in a worker before its own code. A worker cannot fetch the page's blob:
 * URLs on a file:// page in Chrome, so a fetch of a packed path asks the page
 * for the bytes over a MessagePort the page sends as the worker's first message.
 */
function workerPrelude(paths: string[], base: string): string {
  return `(()=>{const P=new Set(${JSON.stringify(paths)}),B=${JSON.stringify(base)};
const look=i=>{try{const u=new URL(i,B);if(u.protocol==="blob:"||u.protocol==="data:")return null;let p=decodeURIComponent(u.pathname);if(u.protocol==="file:")p=p.replace(/^\\/[A-Za-z]:(?=\\/)/,"");return P.has(p)?p:null}catch(e){return null}};
let port=null,queue=[],n=0;const wait=new Map();
self.addEventListener("message",function h(e){const d=e.data;if(!d||!d.__packPort)return;e.stopImmediatePropagation();self.removeEventListener("message",h);port=d.__packPort;port.onmessage=m=>{const r=wait.get(m.data.id);wait.delete(m.data.id);if(r)r(m.data)};queue.forEach(g=>g());queue=[]});
const ask=p=>new Promise(r=>{const go=()=>{const id=++n;wait.set(id,r);port.postMessage({id,path:p})};port?go():queue.push(go)});
const f=self.fetch.bind(self);
self.fetch=(i,o)=>{const s=typeof i==="string"?i:i instanceof URL?i.href:i&&i.url;const p=s&&look(s);return p?ask(p).then(d=>d.bytes?new Response(d.bytes,{status:200,headers:{"content-type":d.type}}):f(i,o)):f(i,o)};
self.__packUrl=p=>new URL(p,B).href;})();\n`;
}

export function installShims(win: typeof window, packed: Packed): void {
  const base = win.location.href;
  const look = (url: string) => {
    const path = packedPath(url, base, (p) => packed.urls.has(p));
    return path ? { path, blob: packed.urls.get(path)! } : null;
  };

  installStorage(win);
  (win as unknown as Record<string, unknown>).__packUrl = (path: string) => packed.urls.get(path) ?? path;

  const realFetch = win.fetch.bind(win);
  win.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const s = urlString(input);
    const hit = s ? look(s) : null;
    return hit ? realFetch(hit.blob, init) : realFetch(input, init);
  }) as typeof fetch;

  const realOpen = win.XMLHttpRequest.prototype.open;
  win.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    const s = urlString(url);
    const hit = s ? look(s) : null;
    return (realOpen as (...a: unknown[]) => void).call(this, method, hit ? hit.blob : url, ...rest);
  } as typeof realOpen;

  // Script blobs the app builds from strings, and the blobs it turns into URLs:
  // a worker made from one is rebuilt with the prelude in front (and as a
  // classic worker where it can be), even if the app revokes the URL at once.
  const texts = new WeakMap<Blob, string>();
  const RealBlob = win.Blob;
  class PackBlob extends RealBlob {
    // Blobs the browser makes (fetch, File) are real Blobs, not PackBlobs.
    static [Symbol.hasInstance](x: unknown) {
      return x instanceof RealBlob;
    }
    constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      const type = options?.type ?? "";
      if (/javascript|ecmascript/.test(type) && parts?.every((p) => typeof p === "string")) texts.set(this, (parts as string[]).join(""));
    }
  }
  win.Blob = PackBlob as typeof Blob;
  const made = new Map<string, Blob>();
  const realCreate = win.URL.createObjectURL.bind(win.URL);
  const realRevoke = win.URL.revokeObjectURL.bind(win.URL);
  win.URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = realCreate(obj);
    if (obj instanceof RealBlob) made.set(url, obj);
    return url;
  };
  win.URL.revokeObjectURL = (url: string) => {
    made.delete(url);
    realRevoke(url);
  };

  const prelude = workerPrelude([...packed.urls.keys()], base);
  const pathOfBlob = new Map<string, string>();
  for (const [path, blob] of packed.urls) pathOfBlob.set(blob, path);
  const sourceOf = (url: string): { part: BlobPart; text: string | null } | null => {
    const fromApp = made.get(url);
    if (fromApp) return { part: fromApp, text: texts.get(fromApp) ?? null };
    const path = pathOfBlob.get(url) ?? look(url)?.path;
    const bytes = path ? packed.bytes(path) : undefined;
    return bytes ? { part: bytes as BlobPart, text: new TextDecoder().decode(bytes) } : null;
  };
  const answer = (port: MessagePort) => {
    port.onmessage = (e: MessageEvent<{ id: number; path: string }>) => {
      const bytes = packed.bytes(e.data.path)?.slice();
      port.postMessage({ id: e.data.id, bytes: bytes ?? null, type: mimeOf(e.data.path) }, bytes ? [bytes.buffer as ArrayBuffer] : []);
    };
  };

  const RealWorker = win.Worker;
  class PackWorker extends RealWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      const source = sourceOf(urlString(url) ?? String(url));
      let wrapped: string | null = null;
      let opts = options;
      if (source) {
        const classic = options?.type === "module" && source.text !== null ? toClassic(source.text) : null;
        if (classic !== null) opts = { ...options, type: "classic" };
        // A module worker's own imports are hoisted above the prelude; the ones
        // left as modules here are single bundled files, so it still runs first.
        wrapped = realCreate(new RealBlob([prelude, classic ?? source.part], { type: "text/javascript" }));
      }
      super(wrapped ?? url, opts);
      if (wrapped) {
        const channel = new MessageChannel();
        answer(channel.port1);
        super.postMessage({ __packPort: channel.port2 }, [channel.port2]);
      }
    }
  }
  win.Worker = PackWorker as typeof Worker;
}
