// Demo pack: the demo app (docs/platform/726) from two or more checkouts, side by
// side in one offline HTML file that opens by double-click.
//
//   bun scripts/demo-pack/pack.ts \
//     --side "Before=../worktrees/before" --side "After=../worktrees/after" \
//     --note "Before=0.29 as shipped" --note "After=the new top bar" \
//     [--scenario lumen-voice] [--title "Reading Partner · 对比"] --out compare.html
//
// A side is a checkout's path or a git ref of this repo (a ref is checked out
// into a temporary worktree that borrows this checkout's node_modules). Each is
// built with VITE_DEMO=1 into one JS module plus its files; files equal across
// sides are stored once. The page shows one row per side, an iPad (desktop
// shell, 1194x834) and an iPhone (phone shell, 390x844) each running the app
// live, with 全屏 per device, 全部回到首页 and 联动操作 (clicks and scrolls
// replayed on the control with the same name in every other device).
//
// How it runs offline: every device is an iframe of the same file with
// ?pack-frame=1&scenario=...&shell=...&touch=1, so the app reads its usual query
// parameters from a real URL. That frame unpacks its side (gzip+base64 in the
// page), turns every file into a blob: URL and answers the app's fetches, XHRs,
// workers and asset URLs from them (runtime/shims.ts). Each frame keeps its own
// in-memory storage, so a reload is a fresh start.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs, type SideArg } from "./args";
import { buildDemo, readBuild, type BuiltSide } from "./build";
import { packContainer, unusedFontFallbacks, type Entry } from "./container";
import { renderPage } from "./page";

const REPO = resolve(import.meta.dir, "../..");
const INTRO = "每台设备都可以直接操作。打开“联动操作”后，在任意一台上点按或滚动，其余设备会跟着做同样的事，方便逐步对比。";
const FOOT = "离线打包的真实产品，使用演示数据；对话内容为预设演示，不会调用模型。";

const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();

/** A checkout to build for `side`: its path, or a temporary worktree of its ref. */
function checkout(side: SideArg, work: string, made: string[]): string {
  if (existsSync(side.source) && statSync(side.source).isDirectory()) return realpathSync(side.source);
  const commit = git("rev-parse", "--verify", `${side.source}^{commit}`);
  const dir = join(work, `src-${commit.slice(0, 12)}`);
  if (existsSync(dir)) return dir;
  git("worktree", "add", "--detach", dir, commit);
  made.push(dir);
  symlinkSync(realpathSync(join(REPO, "node_modules")), join(dir, "node_modules"));
  // The wasm files are copied out of node_modules, not committed.
  for (const script of ["scripts/copy-pdfium-wasm.sh", "scripts/copy-quickjs-wasm.sh"]) {
    if (existsSync(join(dir, script))) execFileSync("bash", [script], { cwd: dir, stdio: "ignore" });
  }
  return dir;
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const gzipB64 = (b: Uint8Array) => Buffer.from(Bun.gzipSync(b as Uint8Array<ArrayBuffer>, { level: 9 })).toString("base64");

async function runtimeSource(): Promise<string> {
  const out = await Bun.build({ entrypoints: [join(import.meta.dir, "runtime/main.ts")], target: "browser", format: "iife", minify: true });
  if (!out.success) throw new Error(out.logs.map(String).join("\n"));
  return out.outputs[0].text();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const work = mkdtempSync(join(tmpdir(), "demo-pack-"));
  const worktrees: string[] = [];
  try {
    const built = new Map<string, BuiltSide>();
    const sides: BuiltSide[] = [];
    for (const side of args.sides) {
      const dir = checkout(side, work, worktrees);
      // Without demo mode the build has no fake host and the app dies at boot.
      if (!existsSync(join(dir, "src/demo/boot.ts"))) {
        throw new Error(`${side.label}: ${side.source} has no demo mode (src/demo/boot.ts); pack a commit that has it`);
      }
      if (!existsSync(join(dir, "src/demo/scenarios", args.scenario))) {
        console.warn(`${side.label}: no scenario "${args.scenario}" in ${side.source}, the app will show "default"`);
      }
      let b = built.get(dir);
      if (!b) {
        console.log(`building ${side.label} from ${dir}`);
        const out = join(work, `dist-${built.size}`);
        await buildDemo(dir, out);
        b = readBuild(out);
        built.set(dir, b);
      }
      sides.push(b);
    }

    const shared = new Map<string, Uint8Array>();
    const sideContainers = sides.map((b) => {
      const skip = unusedFontFallbacks(b.files.keys());
      const manifest: Record<string, string> = {};
      for (const [path, bytes] of b.files) {
        if (skip.has(path)) continue;
        const hash = sha(bytes);
        manifest[path] = hash;
        shared.set(hash, bytes);
      }
      const enc = new TextEncoder();
      const entries: Entry[] = [
        { name: "js", bytes: enc.encode(b.js) },
        { name: "css", bytes: enc.encode(b.css) },
        { name: "head", bytes: enc.encode(b.head) },
        { name: "manifest", bytes: enc.encode(JSON.stringify(manifest)) },
      ];
      return gzipB64(packContainer(entries));
    });
    const files = gzipB64(packContainer([...shared].map(([name, bytes]) => ({ name, bytes }))));

    const html = renderPage({
      config: { title: args.title, scenario: args.scenario, sides: args.sides.map(({ label, note }) => ({ label, note })) },
      intro: INTRO,
      foot: FOOT,
      files,
      sides: sideContainers,
      runtime: await runtimeSource(),
    });
    writeFileSync(args.out, html);
    const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
    console.log(`wrote ${args.out}: ${mb(Buffer.byteLength(html))} (shared files ${mb(files.length)}, sides ${sideContainers.map((s) => mb(s.length)).join(" + ")})`);
  } finally {
    for (const dir of worktrees) {
      try {
        git("worktree", "remove", "--force", dir);
      } catch (e) {
        console.warn(`could not remove worktree ${dir}: ${e}`);
      }
    }
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
