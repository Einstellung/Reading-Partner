// The page opened with ?pack-frame=1: unpack one side and run the app in this
// window, with the real URL the app expects (scenario, shell, touch are query
// parameters it reads itself).

import { mimeOf, unpackContainer } from "../container";
import { installMirror } from "./frame-mirror";
import { installShims } from "./shims";
import { DEVICES, rewriteCssUrls, type Device } from "./urls";
import type { PackConfig } from "./config";

function fromBase64(text: string): Uint8Array {
  const s = text.trim();
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
  if (native) return native(s);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A payload's text, its element taken out of the page so the string can go. */
function takePayload(id: string): string {
  const el = document.getElementById(id);
  if (!el) throw new Error(`payload ${id} missing`);
  const text = el.textContent ?? "";
  el.remove();
  return text;
}

function tellParent(message: Record<string, unknown>) {
  if (window.parent !== window) window.parent.postMessage(message, "*");
}

export async function bootFrame(params: URLSearchParams, config: PackConfig): Promise<void> {
  const side = Number(params.get("pack-side") ?? "0");
  const device = (params.get("pack-device") === "phone" ? "phone" : "tablet") as Device;
  try {
    document.getElementById("pack-compare")?.remove();
    const filesText = takePayload("pack-files");
    const sideText = takePayload(`pack-side-${side}`);
    for (const el of Array.from(document.querySelectorAll('script[id^="pack-side-"]'))) el.remove();

    const files = unpackContainer(await gunzip(fromBase64(filesText)));
    const own = unpackContainer(await gunzip(fromBase64(sideText)));
    const text = (name: string) => new TextDecoder().decode(own.get(name) ?? new Uint8Array());
    const manifest = JSON.parse(text("manifest")) as Record<string, string>;

    const urls = new Map<string, string>();
    const blobOfHash = new Map<string, string>();
    for (const [path, hash] of Object.entries(manifest)) {
      let url = blobOfHash.get(hash);
      if (!url) {
        url = URL.createObjectURL(new Blob([files.get(hash) as BlobPart], { type: mimeOf(path) }));
        blobOfHash.set(hash, url);
      }
      urls.set(path, url);
    }
    installShims(window, { urls, bytes: (path) => files.get(manifest[path]) });

    const label = config.sides[side]?.label ?? `Side ${side + 1}`;
    document.title = `${label} · ${DEVICES[device].name}`;
    const head = document.createElement("template");
    head.innerHTML = text("head");
    for (const node of Array.from(head.content.querySelectorAll("meta"))) document.head.appendChild(node);
    const style = document.createElement("style");
    style.textContent = rewriteCssUrls(text("css"), (p) => urls.get(p) ?? null);
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "root";
    document.body.prepend(root);
    if (window.parent !== window) installMirror(window);

    const app = document.createElement("script");
    app.type = "module";
    app.textContent = text("js");
    document.body.appendChild(app);

    // Ready once the app has drawn something.
    const started = Date.now();
    const poll = window.setInterval(() => {
      if (root.childElementCount > 0 && Date.now() - started > 600) {
        window.clearInterval(poll);
        tellParent({ type: "pack:ready" });
      }
    }, 150);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    document.body.textContent = `Could not start this demo: ${message}`;
    tellParent({ type: "pack:error", message });
    throw e;
  }
}
