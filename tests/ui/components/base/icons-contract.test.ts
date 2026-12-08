// Icon stroke-width normalization contract (docs/ui/726): standard line icons
// share ICON_STROKE_16 / ICON_STROKE_20 / ICON_STROKE_24 rather than inventing
// ad-hoc weights. Only explicitly documented visual exceptions may carry a
// literal strokeWidth.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ICONS_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../src/ui/components/base/icons.tsx",
);

const source = readFileSync(ICONS_PATH, "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("//"))
  .join("\n");

const INTENTIONAL_LITERAL_ALLOWLIST = new Set([
  "IconHighlight", // thick marker underline (1.8)
  "IconAskHere", // thick AI-pen underline (1.9)
  "IconWave", // heavy voice waveform bars (2.4)
  "IconEnd", // heavy hang-up X (2.6)
  "IconBookSparkle", // 24-unit traced book (1.5) + sparkle cavity guard (1.2)
]);

test("icons use normalized ICON_STROKE_* constants except explicit allowlist", () => {
  const fns = source.split(/(?=export function )/).slice(1);
  expect(fns.length).toBeGreaterThan(40);

  const offenders: string[] = [];
  for (const fn of fns) {
    const name = /export function (\w+)/.exec(fn)?.[1] ?? "unknown";
    if (INTENTIONAL_LITERAL_ALLOWLIST.has(name)) continue;
    const literals = [...fn.matchAll(/strokeWidth="([^"]+)"/g)].map((m) => m[1]);
    if (literals.length > 0) offenders.push(`${name}: strokeWidth="${literals.join(", ")}"`);
  }

  expect(offenders).toEqual([]);
});
