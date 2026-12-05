import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import type { Plugin } from "vite";

const MODULE = "virtual:visual-frame-assets";
const RESOLVED = `\0${MODULE}`;
const FRAME = "src/visuals/frame";
const allowedLicenses = new Set(["ISC", "MIT", "BSD-3-Clause", "Unlicense", "CC0-1.0"]);
// These packages are already inlined in the published D3 submodules, so
// esbuild's input list does not see them.
const d3Prebundled = [
  ["d3", "d3-array", "internmap"],
  ["d3", "d3-delaunay", "delaunator"],
  ["d3", "d3-delaunay", "delaunator", "robust-predicates"],
];

function packageDirectory(file: string): string {
  let dir = dirname(file);
  while (dir !== dirname(dir)) {
    if (readdirSync(dir).includes("package.json")) return dir;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate the package for ${file}`);
}

function notice(dir: string): string {
  const { name, version, license } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  if (!allowedLicenses.has(license)) throw new Error(`Review the license for ${name}@${version}: ${license}`);
  const licenseFile = readdirSync(dir).find((file) => /^licen[sc]e(?:\.(?:md|txt))?$/i.test(file));
  if (!licenseFile) throw new Error(`No license notice found for ${name}@${version}`);
  return `${name}@${version} (${license})\n${readFileSync(join(dir, licenseFile), "utf8").trim()}`;
}

function comment(value: string): string {
  return `/*!\n${value.replace(/\*\//g, "* /")}\n*/\n`;
}

async function packageScript(root: string, contents: string, globalName: string, prebundled: string[][] = []) {
  const bundled = await build({
    absWorkingDir: root,
    stdin: { contents, resolveDir: root, sourcefile: `visual-${globalName}.js` },
    format: "iife", globalName, bundle: true, write: false, minify: true, metafile: true,
    target: "es2020", legalComments: "inline",
  });
  const packages = new Set(Object.keys(bundled.metafile!.inputs)
    .filter((file) => file.includes("node_modules/"))
    .map((file) => packageDirectory(resolve(root, file))));
  for (const dependencies of prebundled) {
    const entry = dependencies.reduce((from, dependency) => createRequire(from).resolve(dependency), join(root, "package.json"));
    packages.add(packageDirectory(entry));
  }
  const notices = [...packages].sort().map(notice).join("\n\n");
  return comment(notices) + bundled.outputFiles[0].text;
}

function katex(root: string) {
  const require = createRequire(join(root, "package.json"));
  const packageDir = packageDirectory(require.resolve("katex"));
  const dist = join(packageDir, "dist");
  const fontNotice = readFileSync(join(root, FRAME, "katex-fonts-LICENSE.txt"), "utf8");
  let fonts = 0;
  const css = readFileSync(join(dist, "katex.min.css"), "utf8").replace(/src:([^;{}]+)/g, (src) => {
    const name = src.match(/url\(fonts\/([\w-]+\.woff2)\)/)?.[1];
    if (!name) throw new Error(`Expected a local WOFF2 source in KaTeX CSS: ${src}`);
    fonts++;
    const bytes = readFileSync(join(dist, "fonts", name)).toString("base64");
    return `src:url(data:font/woff2;base64,${bytes}) format("woff2")`;
  });
  if (fonts === 0) throw new Error("The KaTeX frame package has no embedded fonts");
  return {
    css: comment(fontNotice) + css,
    js: comment(notice(packageDir)) + readFileSync(join(dist, "katex.min.js"), "utf8"),
  };
}

async function compile(root: string) {
  const [d3, three, runtime] = await Promise.all([
    packageScript(root, 'export * from "d3";', "d3", d3Prebundled),
    packageScript(root, 'export * from "three"; export { OrbitControls } from "three/addons/controls/OrbitControls.js";', "THREE"),
    build({
      absWorkingDir: root, entryPoints: [`${FRAME}/runtime.ts`],
      format: "iife", bundle: true, write: false, minify: true, target: "es2020",
    }),
  ]);
  return {
    runtime: runtime.outputFiles[0].text,
    libraries: { d3: { js: d3 }, three: { js: three }, katex: katex(root) },
  };
}

/** Compile and cache script strings once per build or Vite server revision. */
export function visualFrameAssets(): Plugin {
  let root: string;
  let assets: ReturnType<typeof compile> | undefined;
  return {
    name: "visual-frame-assets",
    configResolved(config) { root = config.root; },
    resolveId(id) { return id === MODULE ? RESOLVED : undefined; },
    async load(id) {
      if (id !== RESOLVED) return;
      const code = `export default ${JSON.stringify(await (assets ??= compile(root)))};`;
      // Vite's fallback source map would repeat these generated script strings.
      return { code, map: { mappings: "" } };
    },
    handleHotUpdate({ file, server }) {
      if (!relative(root, file).startsWith(`${FRAME}/`)) return;
      assets = undefined;
      const module = server.moduleGraph.getModuleById(RESOLVED);
      if (module) server.moduleGraph.invalidateModule(module);
      server.ws.send({ type: "full-reload" });
    },
  };
}
