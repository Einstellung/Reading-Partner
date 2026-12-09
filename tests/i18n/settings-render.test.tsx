// The Settings screen drawn in another language (docs/ui/81): a static render
// of the whole page with the locale switched, which proves the migrated panels
// read the catalog rather than a literal. Run: bun test.

import { afterEach, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { useDom } from "../support/dom";

// Radix's Select pulls react-dom's client bundle, which decides at evaluation
// whether it is in a browser (docs/pitfall/121, 175): the window comes first.
await useDom();

const { SettingsPage } = await import("../../src/ui/components/SettingsView");
const { getLocale, setLocale } = await import("../../src/i18n");
const { DEFAULT_SETTINGS } = await import("../../src/platform/app/settings");

const initial = getLocale();
afterEach(() => setLocale(initial));

function render(): string {
  return renderToStaticMarkup(
    <SettingsPage
      settings={{ ...DEFAULT_SETTINGS }}
      onSettingsChange={() => {}}
      device={null}
      onDeviceChange={() => {}}
    />,
  );
}

test("the settings body follows the current locale and has three tabs without Experiments", () => {
  setLocale("en");
  const en = render();
  expect(en).toContain("AI &amp; sync");
  expect(en).toContain("Features");
  expect(en).toContain("Optional");
  expect(en).toContain("Providers");
  expect(en).not.toMatch(/role="tab"[^>]*>.*?Experiments/);

  setLocale("zh-CN");
  const zh = render();
  expect(zh).toContain("AI 与同步");
  expect(zh).toContain("功能");
  expect(zh).toContain("可选");
  expect(zh).toContain("服务商");
  expect(zh).not.toContain("Providers");
});
