// The demo's device preview page (docs/platform/726, "设备预览") at
// /demo-devices.html. Dev server only and only with VITE_DEMO=1, so neither
// `bun run dev` nor any build has the route; the page's source lives in
// src/demo/ and is not a build entry (tests/demo/fold.test.ts).
//
// The page is answered here rather than by Vite's own HTML middleware so that it
// goes out without the cross-origin isolation headers in vite.config.ts: under
// `Cross-Origin-Embedder-Policy: require-corp` a frame from another port is
// cross-origin and refused, which would make `?target=` useless (pitfall 738).
// The frames themselves are ordinary app pages and keep the headers.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

export const DEVICES_PATH = "/demo-devices.html";
const SOURCE = fileURLToPath(new URL("../src/demo/devices.html", import.meta.url));

export function demoDevices(enabled: boolean): Plugin {
  return {
    name: "demo-devices",
    apply: (_config, env) => enabled && env.command === "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== "GET" || req.url?.split("?")[0] !== DEVICES_PATH) return next();
        try {
          const html = await server.transformIndexHtml(req.url, await readFile(SOURCE, "utf8"));
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Cache-Control", "no-cache");
          res.end(html);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
