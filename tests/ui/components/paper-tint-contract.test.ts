// The paper tint is a palette swap and nothing else: one block of token
// overrides under `[data-tint="paper"]`, and every surface in the app reaching
// its colour through a token. That second half is the fragile one. A single
// `bg-white` left in a component is a white card sitting in a cream app, and it
// costs nothing to write and nothing to notice — this file is here to make it
// cost a failing test.
//
// The tokens are checked too, because the tint is worthless if the ladder they
// form comes apart: the chat window is three stacked layers and only their
// order makes it read as one.
//
// Source text rather than a render: these are Tailwind classes and CSS custom
// properties, neither of which jsdom resolves. Run: bun test.

import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../../src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

// Comments out, both forms: a comment explaining why a colour was chosen names
// the class it replaced, and a scan that counted those would make the rule
// unexplainable. `/* */` covers the JSX form too, which is that wrapped in
// braces.
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

const styles = readFileSync(join(SRC, "styles.css"), "utf8");

// The relative brightness of the palette, not the exact hexes: a value can be
// nudged, the order it sits in cannot. Sorted brightest first, and the same
// order has to hold in both palettes.
const LADDER = ["--background", "--chat-surface", "--chat-code", "--chat-bubble"];

// The two weight ramps, also brightest first. They are what the components
// outside the chat window are painted from, and their steps carry meaning: a
// chip has to sit deeper than the panel it is on, a row divider has to stay
// lighter than the rule that opens the list. Warming them one by one is how
// two of those steps get swapped by accident.
const RAMPS = [
  ["--muted-faint", "--muted-soft", "--muted", "--muted-strong"],
  ["--border-faint", "--border-subtle", "--border-soft", "--border"],
];

function extractBlock(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{`).exec(styles);
  if (!match) throw new Error(`${selector} block is not declared`);
  let depth = 1;
  let i = match.index + match[0].length;
  const start = i;
  while (i < styles.length && depth > 0) {
    if (styles[i] === "{") depth++;
    else if (styles[i] === "}") depth--;
    i++;
  }
  expect(depth).toBe(0);
  return styles.slice(start, i - 1);
}

// The brace-balanced blocks for :root, paper, and dark themes.
function paletteBlocks(): { base: string; paper: string; dark: string } {
  return {
    base: extractBlock(":root"),
    paper: extractBlock('[data-tint="paper"]'),
    dark: extractBlock('[data-tint="dark"]'),
  };
}

function hex(block: string, token: string): string {
  const match = new RegExp(`${token}:\\s*(#[0-9a-f]{6})`).exec(block);
  if (!match) throw new Error(`${token} is not declared`);
  return match[1];
}

// Perceived brightness is not needed: every value here is a near-neutral, so the
// channel sum orders them the way an eye does.
function brightness(value: string): number {
  const n = Number.parseInt(value.slice(1), 16);
  return (n >> 16) + ((n >> 8) & 0xff) + (n & 0xff);
}

test("the tint attribute only uses paper and dark, declared after the defaults", () => {
  const { base, paper, dark } = paletteBlocks();
  // Default is the attribute being absent. Any third value (`data-tint="none"`
  // / `"default"`) would force rules targeting the default palette to negate it.
  expect(styles).not.toMatch(/\[data-tint=["'](?!paper|dark)/);
  // Same specificity as :root, so source order is why overrides win.
  const rootIdx = styles.indexOf(":root {");
  expect(rootIdx).toBeGreaterThan(-1);
  expect(styles.indexOf('[data-tint="paper"]')).toBeGreaterThan(rootIdx);
  expect(styles.indexOf('[data-tint="dark"]')).toBeGreaterThan(rootIdx);
  expect(base).toContain("--background:");
  expect(paper.indexOf("--background:")).toBeGreaterThan(-1);
  expect(dark.indexOf("--background:")).toBeGreaterThan(-1);
});

// The two jobs --primary used to hold at once. It is the fill of every solid
// control, --accent-line is the green, and the green only ever draws a line.
// They were one token until 0.14, and the whole app came out green; this fails
// the moment they are the same colour again.
test("the solid-control fill is ink and the accent is the green", () => {
  const { base } = paletteBlocks();
  expect(hex(base, "--primary")).toBe("#252922");
  expect(hex(base, "--accent-line")).toBe("#52664e");
  expect(hex(base, "--foreground")).toBe(hex(base, "--primary"));
  // The focus ring is a line, so it follows the accent and not the fill.
  expect(base).toContain("--ring: var(--accent-line);");
  // The second rank is a neutral: no more blue in it than red, and its label is
  // the same ink as body text. A tinted chip is what a selected row used to be.
  const secondary = hex(base, "--secondary");
  expect(Number.parseInt(secondary.slice(5, 7), 16)).toBeLessThanOrEqual(
    Number.parseInt(secondary.slice(1, 3), 16),
  );
  expect(hex(base, "--secondary-foreground")).toBe(hex(base, "--foreground"));
  // Deeper than the panel it sits on, lighter than the pressed state.
  expect(brightness(secondary)).toBeLessThan(brightness(hex(base, "--muted")));
  expect(brightness(secondary)).toBeGreaterThan(brightness(hex(base, "--muted-strong")));
});

test("the reading ladder keeps its order in both palettes", () => {
  const { base, paper } = paletteBlocks();
  for (const block of [base, paper]) {
    const steps = LADDER.map((token) => brightness(hex(block, token)));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]).toBeLessThan(steps[i - 1]);
    }
  }
});

test("the neutral fill and rule ramps keep their order in both palettes", () => {
  const { base, paper } = paletteBlocks();
  for (const ramp of RAMPS) {
    for (const block of [base, paper]) {
      const steps = ramp.map((token) => brightness(hex(block, token)));
      for (let i = 1; i < steps.length; i++) {
        expect(steps[i]).toBeLessThan(steps[i - 1]);
      }
    }
  }
});

test("every tinted token is warmer and darker than the white it replaces", () => {
  const { base, paper } = paletteBlocks();
  const tinted = [
    "--background",
    "--card",
    "--popover",
    "--muted",
    "--accent",
    "--border",
    "--input",
    // Neutral since 0.14, and a neutral is exactly what cannot follow a warm
    // ground on its own.
    "--secondary",
    "--secondary-faint",
    "--secondary-border",
    "--secondary-hover",
    ...LADDER,
    ...RAMPS.flat(),
  ];
  for (const token of new Set(tinted)) {
    const before = Number.parseInt(hex(base, token).slice(1), 16);
    const after = Number.parseInt(hex(paper, token).slice(1), 16);
    const blue = (v: number) => v & 0xff;
    const red = (v: number) => v >> 16;
    // Warmer: less blue than red. A neutral grey left in place is what reads as
    // cold against the rest, which is why --muted and --accent are in this list.
    expect(blue(after)).toBeLessThan(red(after));
    expect(brightness(`#${after.toString(16).padStart(6, "0")}`)).toBeLessThan(
      brightness(`#${before.toString(16).padStart(6, "0")}`),
    );
  }
});

// The shell's sheet is the brightest surface in the window and the ground the
// sidebar stands on is a visible step under it, in both palettes. The step is
// the channel sum, so 30 is about ten levels a channel: below that the sheet
// stops reading as a surface.
test("the shell sheet is the brightest surface and the ground is a visible step under it", () => {
  const { base, paper } = paletteBlocks();
  for (const block of [base, paper]) {
    const sheet = brightness(hex(block, "--sheet"));
    for (const token of ["--background", "--card", "--popover", "--chat-surface"]) {
      expect(sheet).toBeGreaterThanOrEqual(brightness(hex(block, token)));
    }
    expect(sheet - brightness(hex(block, "--shell-ground"))).toBeGreaterThanOrEqual(30);
  }
});

test("the page wash defaults to transparent at the root, not only under the tint", () => {
  const { base, paper } = paletteBlocks();
  // The reader reads this as `var(--page-wash, transparent)` from another
  // branch. The fallback and the declared default have to agree, and the
  // declared one is the one a stylesheet can be read off.
  expect(base).toContain("--page-wash: transparent;");
  expect(hex(paper, "--page-wash")).toBe("#f6efdc");
});

test("the tint is applied before React mounts", () => {
  const main = readFileSync(join(SRC, "main.tsx"), "utf8");
  const applied = main.indexOf("initPaperTint(window)");
  const mounted = main.indexOf("createRoot");
  expect(applied).toBeGreaterThan(0);
  expect(applied).toBeLessThan(mounted);
});

// No exemptions. The last one was the rehearsal's near-black bar, which was
// there for a projected deck; the screen now holds the note the reader reads
// from, so it is on the palette like every other reading surface and a tenth of
// white on it would be the one cold patch in a warm app. Kept as a map with no
// entries rather than deleted, because the shape of an exemption — by file and
// by exact class, so a plain `bg-white` in the same file still fails — is the
// part that took an argument to settle.
const WHITE_ALLOWED = new Map<string, string[]>();

test("nothing in the UI paints itself white outside the palette", () => {
  const offenders: string[] = [];
  for (const path of sources(join(SRC, "ui"))) {
    const relative = path.slice(SRC.length + 1);
    const allowed = WHITE_ALLOWED.get(relative) ?? [];
    for (const match of code(path).matchAll(/bg-white(\/\d+)?/g)) {
      if (!allowed.includes(match[0])) offenders.push(`${relative}: ${match[0]}`);
    }
  }
  expect(offenders).toEqual([]);
});

test("nothing in the UI writes a white hex either", () => {
  const offenders: string[] = [];
  for (const path of sources(join(SRC, "ui"))) {
    // The arbitrary-value and inline-style ways around the class above.
    for (const match of code(path).matchAll(/#fff(fff)?\b/gi)) {
      offenders.push(`${path.slice(SRC.length + 1)}: ${match[0]}`);
    }
  }
  expect(offenders).toEqual([]);
});

// A fill this pale is one of two things. Either it is the palette's own
// neutral or its own accent, in which case it has a token and must use it, or
// it is a status colour thinned almost to the page — the amber of a note, the
// red of a warning — which carries meaning a neutral token would erase. Only the second kind belongs here, and it is
// listed by file and by exact class so a plain grey added to the same file
// still fails.
const PALE_ALLOWED = new Map([
  ["ui/components/library/SavedArticleView.tsx", ["bg-[#fdf8ec]"]],
]);

// 0xe0 is the line: every neutral this palette owns is above it (--muted-strong
// is the deepest at #e3e3db) and every fill below it is dark enough to read as
// a shape rather than as the page.
const PALE = 0xe0;

function channels(value: string): number[] {
  const full = value.length === 4 ? value.replace(/[0-9a-f]/gi, "$&$&") : value;
  const n = Number.parseInt(full.slice(1), 16);
  return [n >> 16, (n >> 8) & 0xff, n & 0xff];
}

test("nothing in the UI fills itself near-white outside the palette", () => {
  const offenders: string[] = [];
  for (const path of sources(join(SRC, "ui"))) {
    const relative = path.slice(SRC.length + 1);
    const allowed = PALE_ALLOWED.get(relative) ?? [];
    const text = code(path);
    // Tailwind's own light neutrals are the other way to write the greys this
    // palette replaced, and they answer to no token at all.
    for (const match of text.matchAll(/bg-(?:neutral|gray|slate|zinc|stone)-(?:50|100|200)\b/g)) {
      offenders.push(`${relative}: ${match[0]}`);
    }
    for (const match of text.matchAll(/bg-\[(#[0-9a-f]{3}|#[0-9a-f]{6})\]/gi)) {
      if (allowed.includes(match[0])) continue;
      if (channels(match[1].toLowerCase()).every((c) => c >= PALE)) offenders.push(`${relative}: ${match[0]}`);
    }
  }
  expect(offenders).toEqual([]);
});
