// Design system guardrails for the pure-UI visual system:
//   1. Global ban on Tailwind `dark:` variants in src/ui/ (themes switch only via CSS variables).
//   2. WCAG 2.1 contrast ratio checks across declared theme blocks.
//   3. Dark theme token completeness guard for `[data-tint='dark']` / `[data-tint="dark"]`.
//   4. Per-file ratchet ceilings on remaining hardcoded classes, shadows, bare z-indexes,
//      `size={null}` buttons and arbitrary spacing — numbers may go down, never up.
//
// Run: bun test.

import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../../src");
const UI = join(SRC, "ui");

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listSources(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out.sort();
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

function extractSelectorBlock(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{`).exec(css);
  if (!match) return null;
  let depth = 1;
  let i = match.index + match[0].length;
  const start = i;
  while (i < css.length && depth > 0) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") depth--;
    i++;
  }
  return depth === 0 ? css.slice(start, i - 1) : null;
}

function parseTokens(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

function resolveColor(tokens: Map<string, string>, name: string, seen = new Set<string>()): string | null {
  const val = tokens.get(name);
  if (!val) return null;
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toLowerCase();
  const varMatch = /^var\((--[a-z0-9-]+)\)$/.exec(val);
  if (varMatch && !seen.has(varMatch[1])) {
    seen.add(varMatch[1]);
    return resolveColor(tokens, varMatch[1], seen);
  }
  return null;
}

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const styles = stripComments(readFileSync(join(SRC, "styles.css"), "utf8"));

function findDarkBlock(css: string): { selector: string; raw: string } | null {
  for (const selector of ['[data-tint="dark"]', "[data-tint='dark']"]) {
    const raw = extractSelectorBlock(css, selector);
    if (raw) return { selector, raw };
  }
  return null;
}

test("no component under src/ui uses Tailwind dark: variants", () => {
  const offenders: string[] = [];
  for (const file of listSources(UI)) {
    const rel = relative(SRC, file);
    const text = stripComments(readFileSync(file, "utf8"));
    const hits = [...text.matchAll(/(?:["'`\s])(dark:[a-zA-Z0-9_[\-][^\s"'`]*)/g)].map((m) => m[1]);
    if (hits.length > 0) offenders.push(`${rel}: ${hits.join(", ")}`);
  }
  expect(offenders).toEqual([]);
});

test("WCAG contrast holds across all declared theme blocks", () => {
  const rootRaw = extractSelectorBlock(styles, ":root");
  expect(rootRaw).not.toBeNull();
  const rootTokens = parseTokens(rootRaw!);

  const paperRaw = extractSelectorBlock(styles, '[data-tint="paper"]');
  expect(paperRaw).not.toBeNull();

  const darkFound = findDarkBlock(styles);
  expect(darkFound).not.toBeNull();

  const themeCandidates: Array<{
    name: string;
    raw: string | null;
    faintFloor: number;
    accentFloor: number;
  }> = [
    { name: ":root", raw: rootRaw, faintFloor: 4.5, accentFloor: 3.0 },
    { name: '[data-tint="paper"]', raw: paperRaw, faintFloor: 4.5, accentFloor: 3.0 },
    {
      name: '[data-reader-paper="dark"]',
      raw: extractSelectorBlock(styles, '[data-reader-paper="dark"]'),
      faintFloor: 4.5,
      accentFloor: 4.5,
    },
    {
      name: darkFound!.selector,
      raw: darkFound!.raw,
      faintFloor: 4.5,
      accentFloor: 4.5,
    },
  ];

  for (const entry of themeCandidates) {
    if (!entry.raw) continue;
    const merged = new Map(rootTokens);
    for (const [k, v] of parseTokens(entry.raw)) merged.set(k, v);

    const bg = resolveColor(merged, "--background")!;
    const card = resolveColor(merged, "--card")!;
    const fg = resolveColor(merged, "--foreground")!;
    const mutedFg = resolveColor(merged, "--muted-foreground")!;
    const faintFg = resolveColor(merged, "--faint-foreground")!;
    const cardFg = resolveColor(merged, "--card-foreground")!;
    const primary = resolveColor(merged, "--primary")!;
    const primaryFg = resolveColor(merged, "--primary-foreground")!;
    const accent = resolveColor(merged, "--accent-line")!;

    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(mutedFg, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cardFg, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(primaryFg, primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(faintFg, bg)).toBeGreaterThanOrEqual(entry.faintFloor);
    expect(contrastRatio(accent, bg)).toBeGreaterThanOrEqual(entry.accentFloor);
  }
});

test("dark theme covers every hex colour token declared in :root", () => {
  const darkFound = findDarkBlock(styles);
  expect(darkFound).not.toBeNull();

  const rootRaw = extractSelectorBlock(styles, ":root")!;
  const rootTokens = parseTokens(rootRaw);
  const darkTokens = parseTokens(darkFound!.raw);

  // Rail pot hues and solid-red white text remain invariant across light/dark.
  const THEME_INVARIANT = new Set([
    "--rail-1",
    "--rail-2",
    "--rail-3",
    "--rail-4",
    "--rail-5",
    "--destructive-foreground",
  ]);

  const missing: string[] = [];
  for (const [token, value] of rootTokens) {
    if (THEME_INVARIANT.has(token)) continue;
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) continue;
    if (!darkTokens.has(token)) missing.push(token);
  }
  expect(missing).toEqual([]);
});

interface RatchetCeiling {
  neutral?: number;
  namedShadow?: number;
  arbitraryShadow?: number;
  bareZ?: number;
  sizeNull?: number;
  arbitrarySpacing?: number;
}

// Baseline ceilings with App.tsx and ReceiptPart.tsx preserved untouched under
// strict UI-only isolation, plus what main brought in at the merge of the
// visual layer (Lumen's row, the home hero, the update pill, the lesson's
// passage), and the conversation, Markdown, prep and lesson surfaces as main
// has them; remaining debt may only decrease.
const RATCHET_CEILINGS: Record<string, RatchetCeiling> = {
  "App.tsx": { namedShadow: 1, arbitraryShadow: 1, bareZ: 3 },
  "ui/components/chat/Composer.tsx": { neutral: 7, namedShadow: 2, arbitraryShadow: 1 },
  "ui/components/chat/DispatchPart.tsx": { neutral: 4 },
  "ui/components/chat/ReceiptPart.tsx": { neutral: 3 },
  "ui/components/chat/MessageList.tsx": { neutral: 11, namedShadow: 1, arbitraryShadow: 1, sizeNull: 1 },
  "ui/components/chat/ReadingHereQuote.tsx": { neutral: 2 },
  "ui/components/chat/call/CallBubble.tsx": { neutral: 4, arbitraryShadow: 1, sizeNull: 2 },
  "ui/components/chat/call/CallView.tsx": { neutral: 2, arbitraryShadow: 2 },
  "ui/components/chat/call/ChatPipCard.tsx": { neutral: 3, arbitraryShadow: 2, sizeNull: 1 },
  "ui/components/chat/call/DeleteThreadButton.tsx": { neutral: 1, arbitraryShadow: 1 },
  "ui/components/chat/call/LessonChips.tsx": { arbitraryShadow: 1 },
  "ui/components/chat/call/ReadingPipCard.tsx": { arbitraryShadow: 1 },
  "ui/components/chat/call/call-layout.ts": { bareZ: 1 },
  "ui/components/chat/call/passage-flight.ts": { neutral: 1, arbitraryShadow: 1 },
  "ui/components/chat/voice/HoldToTalk.tsx": { neutral: 1, namedShadow: 1 },
  "ui/components/chat/voice/MicButton.tsx": { neutral: 6 },
  "ui/components/common/AppSidebar.tsx": { sizeNull: 1 },
  "ui/components/common/UpdateEntry.tsx": { arbitraryShadow: 1 },
  "ui/components/companion/Companion.tsx": { sizeNull: 1 },
  "ui/components/companion/DoorChat.tsx": { namedShadow: 2 },
  "ui/components/companion/LumenTop.tsx": { arbitraryShadow: 3 },
  "ui/components/markdown/FigureCard.tsx": { neutral: 3 },
  "ui/components/markdown/MarkdownRenderer.tsx": { neutral: 3 },
  "ui/components/phone/lesson/PhoneBookLesson.tsx": { arbitraryShadow: 1 },
  "ui/components/phone/reader/PhoneReaderBar.tsx": { sizeNull: 1, arbitraryShadow: 1 },
  "ui/components/reader/PrepPanel.tsx": { neutral: 33 },
  "ui/components/reader/sidebar/Sidebar.tsx": { bareZ: 1 },
  "ui/components/shelf/HomeHero.tsx": { arbitraryShadow: 1 },
  "ui/components/ui/button.tsx": { arbitraryShadow: 2 },
};

// Arbitrary spacing (docs/ui/1023-栅格与节奏.md): a padding, margin, gap, inset or
// height written as a bracketed literal (`py-[7px]`, `top-[10px]`, `min-h-[44px]`)
// instead of a step of the 4px scale or a named layout token (`min-h-row-compact`,
// `gap-rows`, `mt-section`). Counted per file at the migration to ListRow and
// PageScaffold; a file not listed is held at zero.
const ARBITRARY_SPACING_CEILINGS: Record<string, number> = {
  "ui/components/base/shell-sheet.ts": 7,
  "ui/components/chat/Composer.tsx": 2,
  "ui/components/chat/MessageList.tsx": 3,
  "ui/components/chat/PicturePart.tsx": 1,
  "ui/components/chat/VisualPart.tsx": 2,
  "ui/components/chat/voice/HoldToTalk.tsx": 1,
  "ui/components/common/MaterialFigureScope.tsx": 1,
  "ui/components/common/UpdateEntry.tsx": 1,
  "ui/components/companion/BoxCard.tsx": 1,
  "ui/components/companion/CallResultCard.tsx": 1,
  "ui/components/companion/Companion.tsx": 8,
  "ui/components/companion/DoorChat.tsx": 1,
  "ui/components/companion/HomeLumen.tsx": 2,
  "ui/components/companion/IntakeCard.tsx": 3,
  "ui/components/companion/LumenCallScreen.tsx": 1,
  "ui/components/companion/LumenTop.tsx": 4,
  "ui/components/library/LibraryScreen.tsx": 3,
  "ui/components/library/topic/NewRetellDialog.tsx": 2,
  "ui/components/markdown/MarkdownRenderer.tsx": 52,
  "ui/components/phone/PhoneHome.tsx": 1,
  "ui/components/phone/PhoneShelf.tsx": 2,
  "ui/components/phone/reader/PhoneContentsSheet.tsx": 4,
  "ui/components/phone/reader/PhoneDisplaySheet.tsx": 1,
  "ui/components/phone/reader/PhoneReader.tsx": 1,
  "ui/components/phone/reader/PhoneReaderBar.tsx": 1,
  "ui/components/phone/reader/SteppedTrack.tsx": 4,
  "ui/components/reader/AnnotationPopup.tsx": 1,
  "ui/components/rehearsal/RehearsalView.tsx": 1,
  "ui/components/shelf/CoverBand.tsx": 5,
  "ui/components/shelf/HomeHero.tsx": 9,
  "ui/components/shelf/cardStyles.ts": 4,
  "ui/components/ui/alert-dialog.tsx": 2,
  "ui/components/ui/button.tsx": 7,
  "ui/components/ui/dialog.tsx": 2,
  "ui/components/ui/input.tsx": 1,
  "ui/components/ui/select.tsx": 3,
  "ui/components/ui/tabs.tsx": 2,
  "ui/components/ui/toggle-group.tsx": 2,
};

const RE_ARB_SPACING =
  /(?<![\w-])-?(?:p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|h|min-h|max-h|size)-\[[^\]\s]+\]/g;

const RE_NEUTRAL =
  /\b(?:text|bg|border|ring|from|to|via|divide|placeholder:text)-(?:neutral|gray|slate|zinc|stone)-\d+\b/g;
const RE_NAMED_SHADOW = /\bshadow-(?:2xs|xs|sm|md|lg|xl|2xl)\b/g;
const RE_ARB_SHADOW = /\bshadow-\[[^\]]+\]/g;
const RE_BARE_Z = /\bz-(?:30|40|50|\[\d+\])\b/g;
const RE_SIZE_NULL = /\bsize=\{null\}/g;

test("hardcoded UI debt only decreases across src/ui and app shells", () => {
  for (const rel of [...Object.keys(RATCHET_CEILINGS), ...Object.keys(ARBITRARY_SPACING_CEILINGS)]) {
    expect(existsSync(join(SRC, rel))).toBe(true);
  }

  const targets = [...listSources(UI), join(SRC, "App.tsx"), join(SRC, "PhoneApp.tsx")];
  const violations: string[] = [];

  for (const file of targets) {
    const rel = relative(SRC, file);
    const text = stripComments(readFileSync(file, "utf8"));
    const ceiling: RatchetCeiling = {
      ...RATCHET_CEILINGS[rel],
      arbitrarySpacing: ARBITRARY_SPACING_CEILINGS[rel] ?? 0,
    };

    const actual = {
      neutral: (text.match(RE_NEUTRAL) ?? []).length,
      namedShadow: (text.match(RE_NAMED_SHADOW) ?? []).length,
      arbitraryShadow: (text.match(RE_ARB_SHADOW) ?? []).length,
      bareZ: rel === "ui/components/ui/overlay.tsx" ? 0 : (text.match(RE_BARE_Z) ?? []).length,
      sizeNull: (text.match(RE_SIZE_NULL) ?? []).length,
      arbitrarySpacing: (text.match(RE_ARB_SPACING) ?? []).length,
    };

    for (const metric of Object.keys(actual) as Array<keyof RatchetCeiling>) {
      const limit = ceiling[metric] ?? 0;
      if (actual[metric] > limit) {
        violations.push(`${rel} [${metric}]: ${actual[metric]} > ceiling ${limit}`);
      }
    }
  }

  expect(violations).toEqual([]);
});
