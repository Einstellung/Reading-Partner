/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Set to "1" only by the iOS simulator smoke workflow to build the engine
  // smoke check in place of the app (see src/smoke, src/main.tsx).
  readonly VITE_SMOKE?: string;
  // "play" only for a Google Play build; the GitHub APK leaves it unset and
  // counts as "direct" (src/platform/license/config.ts, docs/platform/713).
  readonly VITE_ANDROID_DISTRIBUTION?: string;
  // "1" only for `bun run demo`: the app on a fake host with scenario data, in a
  // plain browser (src/demo, docs/platform/726).
  readonly VITE_DEMO?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
