import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { simBridge } from "./scripts/sim-bridge";
import { demoDevices } from "./scripts/demo-devices";
import { visualFrameAssets } from "./scripts/visual-frame-assets";

// Cross-origin isolation, kept but not for the reason it was added. The wasm was
// believed to be a pthread build needing SharedArrayBuffer; it is not, and the
// reader runs with crossOriginIsolated false in the packaged app (pitfall 21).
// Production gets the same headers from tauri.conf.json (app.security.headers).
const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// `tauri ios dev` sets this to the Mac's LAN address: the phone loads the
// frontend over the network, so the dev server has to answer on something other
// than loopback. Unset everywhere else, and `host: undefined` / `hmr: undefined`
// are Vite's own defaults, so desktop dev is untouched. Port 1422 for the HMR
// socket because 1421 is `vite preview`.
// `|| undefined` rather than a bare read: Vite only special-cases undefined,
// false and true, so an empty string reaches `listen(port, "")` and Node binds
// the unspecified address — `TAURI_DEV_HOST=` typed to unset it would do the
// exact opposite and put the checkout root on every interface over plain HTTP.
const devHost = process.env.TAURI_DEV_HOST || undefined;

// `bun run demo` (docs/platform/726).
const demo = process.env.VITE_DEMO === "1";

// Tauri expects a fixed port and no clearing of the terminal.
export default defineConfig({
  // simBridge is dev-only (apply: "serve") and loopback-only: it injects the
  // eval channel the iOS simulator loop drives the webview through
  // (scripts/ios-sim.sh), and installs nothing once `server.host` puts this
  // server on an address other machines can reach.
  // The demo server (docs/platform/726) runs in a plain browser, not the
  // simulator, and leaves the bridge out: every page it injects into holds a
  // long poll open, and the device preview's six pages took all six of the
  // browser's connections to this host, so no frame ever loaded (pitfall 738).
  // demoDevices serves that preview page, on a VITE_DEMO=1 dev server only.
  plugins: [react(), tailwindcss(), visualFrameAssets(), ...(demo ? [] : [simBridge()]), demoDevices(demo)],
  clearScreen: false,
  // Matches the `paths` entry in tsconfig.json; the shadcn CLI writes `@/`
  // imports into every component it generates.
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // foliate-js is vendored, not a package: the author publishes none. The
      // alias is what lets app code write `foliate-js/view.js` instead of
      // counting `../` out of src/ into the repo root. vendor/foliate-js/README.md
      // records the upstream commit and the patches.
      "foliate-js": fileURLToPath(new URL("./vendor/foliate-js", import.meta.url)),
    },
  },
  server: {
    host: devHost,
    port: 1420,
    strictPort: true,
    hmr: devHost ? { protocol: "ws", host: devHost, port: 1422 } : undefined,
    headers: isolationHeaders,
    // Transform the entry graph while the Rust side is still compiling, instead
    // of on the first page load. Dev serves ~410 separate modules and Vite
    // transforms each one on demand, so a cold server spends that work under a
    // blank window: measured in the Tauri webview, first contentful paint drops
    // from 1306ms to 408ms with these three warmed. `beforeDevCommand` starts
    // Vite a full cargo build before the window opens, so the warm-up is free.
    // Both shells are listed because main.tsx picks between them at runtime.
    warmup: { clientFiles: ["./src/main.tsx", "./src/App.tsx", "./src/PhoneApp.tsx"] },
    watch: {
      // src-tauri and top-level plugins/ hold native Rust/Swift/Kotlin crates
      // whose Cargo target/ trees exhaust inotify watches; anchor plugins/ to
      // the checkout root so src/sources/plugins/ stays watched for HMR.
      // .claude holds agent worktrees whose file churn must not trigger reloads
      // in the user's dev session. Only this checkout's own .claude:
      // "**/.claude/**" also matches a server started inside a worktree, which
      // then never sees an edit (pitfall 628).
      ignored: [
        "**/src-tauri/**",
        fileURLToPath(new URL("./plugins/**", import.meta.url)),
        fileURLToPath(new URL("./.claude/**", import.meta.url)),
        "**/.playwright-mcp/**",
      ],
    },
  },
  preview: { port: 1421, strictPort: true, headers: isolationHeaders },
  // The test harnesses (embedpdf-spike.html for the engine, chat-aside-spike.html
  // for the pens on a reply) are dev-only: Vite serves them on demand, but only
  // index.html is an entry, so neither is built into the production bundle.
});
