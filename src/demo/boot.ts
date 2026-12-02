// The demo mode's switch (docs/platform/726). main.tsx imports this first, so
// with VITE_DEMO=1 the fake host is in place before any app module asks for
// Tauri. Every other build folds the guard to false, and the host, the
// scenarios and the books go with it (tests/demo/fold.test.ts).
import { installDemoHost } from "./host";
import { installTouchEmulation, wantsTouch } from "./touch";

if (import.meta.env.VITE_DEMO === "1") {
  // Before the host: it picks iOS or macOS from the pointer it reads.
  if (wantsTouch(window.location.search)) installTouchEmulation(window);
  // Taken before the fetch bridge replaces the global: the books come from the
  // dev server, never through the fake host.
  const fetchLocal = window.fetch.bind(window);
  installDemoHost(
    import("./load").then(
      (m) => m.loadDemo(fetchLocal),
      (e: unknown) => console.error("[demo] could not load the scenario", e),
    ),
  );
}
