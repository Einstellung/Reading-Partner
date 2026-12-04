// Build one side of a demo pack: the demo app (VITE_DEMO=1) from a checkout,
// as one JS file plus its assets, with every asset URL in the JS turned into a
// call the pack's runtime answers with a blob: URL.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

/** Global the pack runtime defines before the app's script runs. */
export const PACK_URL_GLOBAL = "__packUrl";

export interface BuiltSide {
  /** Entry JS, the whole app in one module. */
  js: string;
  /** The app's stylesheet(s), concatenated. */
  css: string;
  /** Extra `<head>` markup from the built index.html (meta, title). */
  head: string;
  /** Every other file of the build, keyed by its served path ("/assets/x.woff2"). */
  files: Map<string, Uint8Array>;
}

type ViteModule = {
  build: (config: Record<string, unknown>) => Promise<unknown>;
};

/**
 * Run `vite build` in `root` with the repo's own config, demo mode on, chunks
 * inlined, into `outDir`.
 */
export async function buildDemo(root: string, outDir: string): Promise<void> {
  const viteEntry = join(root, "node_modules/vite/dist/node/index.js");
  if (!existsSync(viteEntry)) throw new Error(`no vite in ${root}/node_modules`);
  const vite = (await import(pathToFileURL(viteEntry).href)) as ViteModule;
  process.env.VITE_DEMO = "1";
  await vite.build({
    root,
    configFile: join(root, "vite.config.ts"),
    mode: "production",
    base: "/",
    logLevel: "warn",
    clearScreen: false,
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1e9,
      modulePreload: false,
      // Every asset stays a file: the runtime serves it as a blob.
      assetsInlineLimit: 0,
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
    worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
    experimental: {
      renderBuiltUrl(filename: string, ctx: { hostType: string }) {
        if (ctx.hostType === "js") return { runtime: `${PACK_URL_GLOBAL}(${JSON.stringify(`/${filename}`)})` };
        return undefined;
      },
    },
  });
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;

/** Read a finished build back: entry JS, CSS, head markup and the rest of the files. */
export function readBuild(outDir: string): BuiltSide {
  const html = readFileSync(join(outDir, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*type="module"[^>]*><\/script>/g)].map((m) => attr(m[0], "src"));
  if (scripts.length !== 1 || !scripts[0]) throw new Error(`expected one module entry in ${outDir}/index.html, found ${scripts.length}`);
  const entry = scripts[0];
  const styles = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((m) => attr(m[0], "href")).filter((h): h is string => !!h);
  const metas = [...html.matchAll(/<meta\b[^>]*>/g)].map((m) => m[0]).filter((m) => !/charset/i.test(m));
  const title = html.match(/<title>[^<]*<\/title>/)?.[0] ?? "";

  const files = new Map<string, Uint8Array>();
  for (const abs of walk(outDir)) {
    const served = `/${relative(outDir, abs).split("\\").join("/")}`;
    if (served === "/index.html" || served === entry || styles.includes(served)) continue;
    // Source maps and leftover chunks never load at runtime.
    if (served.endsWith(".map")) continue;
    files.set(served, new Uint8Array(readFileSync(abs)));
  }
  const at = (p: string) => readFileSync(join(outDir, p.replace(/^\//, "")), "utf8");
  return { js: at(entry), css: styles.map(at).join("\n"), head: [...metas, title].join(""), files };
}
