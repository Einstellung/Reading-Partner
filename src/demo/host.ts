// The Tauri host, faked for the demo build (VITE_DEMO=1, docs/platform/DEMO).
// Installs window.__TAURI_INTERNALS__ before any app module runs, so the app
// takes its device code path in a plain browser and every host call lands here:
// AppData is an in-memory map seeded from src/demo/data, the network plugins
// refuse, and everything else answers null. Nothing here imports app code — it
// has to run before the app's modules are evaluated.

type Args = Record<string, unknown> | Uint8Array | ArrayBuffer | undefined;
type Options = { headers?: Record<string, string> } | undefined;
export type DemoCommand = (args: Record<string, unknown>) => unknown;

const files = new Map<string, Uint8Array>();
const dirs = new Set<string>([""]);
const mtimes = new Map<string, number>();
const commands = new Map<string, DemoCommand>();
const unknown = new Set<string>();
let savedFile: ((path: string, contents: string | null) => void) | undefined;

const norm = (path: string) => path.replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
const parent = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

function mkdirp(path: string): void {
  let p = norm(path);
  while (p && !dirs.has(p)) {
    dirs.add(p);
    p = parent(p);
  }
}

/** Put a file into the demo AppData (the seed, before the app reads anything). */
export function putFile(path: string, bytes: Uint8Array | string): void {
  const p = norm(path);
  mkdirp(parent(p));
  files.set(p, typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
  mtimes.set(p, Date.now());
}

/** Mirror app writes for the files the scenario keeps across a reload. */
export function onDemoFileWrite(listener: typeof savedFile): void {
  savedFile = listener;
}

export function readFile(path: string): Uint8Array | undefined {
  return files.get(norm(path));
}

/** Answer a host command the defaults below do not (the fake voice, say). */
export function handleCommand(name: string, run: DemoCommand): void {
  commands.set(name, run);
}

const listeners = new Map<string, number[]>();
const callbacks = new Map<number, (data: unknown) => void>();
let nextCallback = 1;
let nextEventId = 1;

/** Deliver a host event, as Rust's `emit` would. */
export function emitHostEvent(event: string, payload: unknown): void {
  for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id: nextEventId++, payload });
}

function bytesOf(data: Args): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array();
}

function out(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

function missing(path: string): never {
  throw `No such file or directory (os error 2): ${path}`;
}

function listDir(path: string): { name: string; isFile: boolean; isDirectory: boolean; isSymlink: boolean }[] {
  const p = norm(path);
  if (!dirs.has(p)) missing(path);
  const prefix = p ? `${p}/` : "";
  const seen = new Map<string, boolean>();
  for (const f of files.keys()) {
    if (!f.startsWith(prefix)) continue;
    const rest = f.slice(prefix.length);
    if (!rest.includes("/")) seen.set(rest, true);
  }
  for (const d of dirs) {
    if (!d || !d.startsWith(prefix)) continue;
    const rest = d.slice(prefix.length);
    if (rest && !rest.includes("/")) seen.set(rest, false);
  }
  return [...seen].map(([name, isFile]) => ({ name, isFile, isDirectory: !isFile, isSymlink: false }));
}

function removePath(path: string): void {
  const p = norm(path);
  if (files.delete(p)) {
    savedFile?.(p, null);
    return;
  }
  if (!dirs.has(p)) missing(path);
  for (const f of [...files.keys()]) if (f.startsWith(`${p}/`)) files.delete(f);
  for (const d of [...dirs]) if (d === p || d.startsWith(`${p}/`)) dirs.delete(d);
}

function statOf(path: string) {
  const p = norm(path);
  const file = files.get(p);
  if (!file && !dirs.has(p)) missing(path);
  const t = mtimes.get(p) ?? Date.now();
  return {
    isFile: !!file,
    isDirectory: !file,
    isSymlink: false,
    size: file?.length ?? 0,
    mtime: t,
    atime: t,
    birthtime: t,
    readonly: false,
    fileAttributes: null,
    dev: null,
    ino: null,
    mode: null,
    nlink: null,
    uid: null,
    gid: null,
    rdev: null,
    blksize: null,
    blocks: null,
  };
}

function writeFrom(data: Args, options: Options): void {
  const path = decodeURIComponent(options?.headers?.path ?? "");
  const opts = JSON.parse(options?.headers?.options ?? "{}") as { append?: boolean };
  const bytes = bytesOf(data);
  const old = opts.append ? files.get(norm(path)) : undefined;
  if (old) {
    const joined = new Uint8Array(old.length + bytes.length);
    joined.set(old);
    joined.set(bytes, old.length);
    putFile(path, joined);
  } else putFile(path, bytes);
}

async function invoke(cmd: string, raw: Args, options: Options): Promise<unknown> {
  const args = (raw && !(raw instanceof Uint8Array) && !(raw instanceof ArrayBuffer) ? raw : {}) as Record<
    string,
    unknown
  >;
  const path = typeof args.path === "string" ? args.path : "";
  const own = commands.get(cmd);
  if (own) return own(args);
  switch (cmd) {
    case "plugin:fs|exists":
      return files.has(norm(path)) || dirs.has(norm(path));
    case "plugin:fs|read_file":
    case "plugin:fs|read_text_file":
      return out(files.get(norm(path)) ?? missing(path));
    case "plugin:fs|write_file":
    case "plugin:fs|write_text_file":
      return writeFrom(raw, options);
    case "write_text_file_atomic": {
      const contents = String(args.contents ?? "");
      putFile(path, contents);
      savedFile?.(norm(path), contents);
      return null;
    }
    case "quarantine_file":
      return null;
    case "plugin:fs|mkdir":
      return mkdirp(path);
    case "plugin:fs|read_dir":
      return listDir(path);
    case "plugin:fs|remove":
      return removePath(path);
    case "plugin:fs|rename": {
      const from = norm(String(args.oldPath));
      const to = norm(String(args.newPath));
      const bytes = files.get(from) ?? missing(from);
      files.delete(from);
      return putFile(to, bytes);
    }
    case "plugin:fs|stat":
    case "plugin:fs|lstat":
      return statOf(path);
    case "plugin:fs|size":
      return files.get(norm(path))?.length ?? 0;
    case "plugin:event|listen": {
      const event = String(args.event);
      listeners.set(event, [...(listeners.get(event) ?? []), args.handler as number]);
      return args.handler;
    }
    case "plugin:event|unlisten":
    case "plugin:event|emit":
    case "plugin:event|emit_to":
      return null;
    case "plugin:os|locale":
      return navigator.language;
    case "plugin:os|hostname":
      return "demo";
    case "plugin:app|version":
      return "0.0.0-demo";
    case "plugin:app|name":
      return "Lumen";
    case "plugin:path|resolve_directory":
      return "/demo/appdata";
    case "plugin:path|join":
      return (args.paths as string[]).join("/");
    case "device_model":
      return null;
    // The fake phone's speech engine is installed, so a lecture never stops at
    // the model download (voice/readiness.ts reads this before it speaks).
    case "plugin:voice|tts_engine_status": {
      const engine = { running: false, error: null, ready: true, configured: true, haveBytes: 0, totalBytes: 0, files: [] };
      return {
        active: "moss-nano",
        selected: "moss-nano",
        latestReady: true,
        usingLegacy: false,
        updateAvailable: false,
        updateBytes: 0,
        listenReady: true,
        listenHaveBytes: 0,
        listenTotalBytes: 0,
        engines: [],
        mossNano: engine,
        kokoro: engine,
      };
    }
  }
  if (cmd.startsWith("plugin:http|")) throw "demo: the network is off";
  if (!unknown.has(cmd)) {
    unknown.add(cmd);
    console.debug("[demo] host command answered null:", cmd);
  }
  return null;
}

/**
 * Stand in for the Tauri runtime. `?os=ios` or `?os=macos` picks the OS the app
 * is told it is on; without it, iOS for a coarse pointer (the iPad and phone
 * forms), macOS otherwise. The device frames of a demo pack pass os=ios, so an
 * iPad driven by a mouse (hover on) still has what iOS has, the composer's mic.
 */
export function installDemoHost(ready: Promise<unknown>): void {
  const w = window as unknown as Record<string, unknown>;
  const os = new URLSearchParams(location.search).get("os");
  const touch = os === "ios" || os === "macos" ? os === "ios" : (window.matchMedia?.("(pointer: coarse)").matches ?? false);
  w.__TAURI_OS_PLUGIN_INTERNALS__ = {
    platform: touch ? "ios" : "macos",
    version: touch ? "26.1" : "15.0",
    family: "unix",
    os_type: touch ? "ios" : "macos",
    arch: "aarch64",
    exe_extension: "",
    eol: "\n",
  };
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (event: string, id: number) =>
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((h) => h !== id),
      ),
  };
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    plugins: {},
    invoke: async (cmd: string, args: Args, options: Options) => {
      await ready;
      return invoke(cmd, args, options);
    },
    transformCallback: (callback: (data: unknown) => void, once = false) => {
      const id = nextCallback++;
      callbacks.set(id, (data) => {
        if (once) callbacks.delete(id);
        callback?.(data);
      });
      return id;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    runCallback: (id: number, data: unknown) => callbacks.get(id)?.(data),
    callbacks,
    convertFileSrc: (path: string) => path,
  };
}
