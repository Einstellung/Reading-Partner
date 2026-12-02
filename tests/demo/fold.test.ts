// The demo mode must cost a release build nothing (docs/platform/726): with
// VITE_DEMO unset, boot.ts folds to an empty module, so neither the fake host
// nor a scenario nor a book reaches the bundle. Built for real with Vite, from
// the one door main.tsx opens.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, type Rollup } from "vite";

const ROOT = join(import.meta.dir, "../..");

async function bundle(env: Record<string, string>): Promise<Rollup.RollupOutput> {
  const out = await build({
    configFile: false,
    root: ROOT,
    logLevel: "silent",
    define: Object.fromEntries(Object.entries(env).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)])),
    build: {
      write: false,
      minify: false,
      lib: { entry: join(ROOT, "src/demo/boot.ts"), formats: ["es"], fileName: "boot" },
      // The scenario loader and everything behind it stay out of this build
      // either way; what is measured is whether boot reaches for them.
      rollupOptions: { external: [/\/demo\/load(\.ts)?$/, /^\.\/load$/] },
    },
  });
  return (Array.isArray(out) ? out[0] : out) as Rollup.RollupOutput;
}

describe("demo fold", () => {
  test("main.tsx reaches the demo only through boot.ts", () => {
    const main = readFileSync(join(ROOT, "src/main.tsx"), "utf8");
    expect(main.match(/from "\.\/demo\/[^"]*"|import "\.\/demo\/[^"]*"/g)).toEqual(['import "./demo/boot"']);
  });

  test("without VITE_DEMO the build carries no host, no scenario and no book", async () => {
    const out = await bundle({ VITE_DEMO: "" });
    const code = out.output.map((o) => (o.type === "chunk" ? o.code : "")).join("\n");
    expect(code).not.toContain("__TAURI_INTERNALS__");
    expect(code).not.toContain("load");
    expect(out.output.filter((o) => o.type === "asset")).toEqual([]);
    expect(code.trim().length).toBeLessThan(200);
  }, 60_000);

  test("with VITE_DEMO=1 the same build installs the host", async () => {
    const out = await bundle({ VITE_DEMO: "1" });
    const code = out.output.map((o) => (o.type === "chunk" ? o.code : "")).join("\n");
    expect(code).toContain("__TAURI_INTERNALS__");
  }, 60_000);
});
