// The rows a person clicks through in a list come from ui/list-row.tsx
// (docs/ui/1023-栅格与节奏.md), so a list is one of its densities rather than a
// padding of its own. Read off the source, in the style of primitive-contract.
//
// Run: bun test.

import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const COMPONENTS = join(dirname(fileURLToPath(import.meta.url)), "../../../src/ui/components");

function read(rel: string): string {
  return readFileSync(join(COMPONENTS, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listSources(p));
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(p);
  }
  return out.sort();
}

test("each density is a height token, and the group draws the gap or the hairlines", () => {
  const source = read("ui/list-row.tsx");
  for (const token of ["min-h-row-compact", "min-h-row ", "min-h-row-comfortable", "gap-rows", "divide-y"]) {
    expect(source).toContain(token);
  }
  // No literal heights: the tokens are the only place a row's height is set.
  expect(source).not.toMatch(/min-h-\[|(?<![\w-])h-\d/);
});

// The lists migrated onto ListRow, and the element each one's rows are.
const LISTS = [
  "reader/sidebar/OutlineView.tsx",
  "reader/sidebar/TraceList.tsx",
  "phone/reader/PhoneMarksList.tsx",
  "phone/lesson/PhoneChapterSheet.tsx",
  "phone/PhoneShelf.tsx",
  "library/topic/RetellSection.tsx",
  "library/topic/RehearsalSection.tsx",
  "shelf/ArticleRows.tsx",
  "shelf/MoveToTopicDialog.tsx",
  "SettingsView.tsx",
  "common/PageNav.tsx",
];

test("the clickable rows of every list come from ListRow", () => {
  for (const file of LISTS) {
    expect([file, /<ListRow\b/.test(read(file))]).toEqual([file, true]);
  }
});

// A full-width, left-aligned <button> is a list row by shape. Outside ListRow
// it is a row with a height of its own. The ones left are not rows of a list:
// a Prep card's own header and an observation's disclosure, which open the card
// they head.
const NOT_ROWS = new Set(["reader/PrepPanel.tsx", "library/topic/ObservationPanel.tsx"]);

test("no list draws a row-shaped <button> of its own", () => {
  const offenders: string[] = [];
  for (const path of listSources(COMPONENTS)) {
    const rel = relative(COMPONENTS, path);
    if (rel.startsWith("ui/") || NOT_ROWS.has(rel)) continue;
    const source = read(rel);
    for (const m of source.matchAll(/<button\b[^>]*?className="([^"]*)"/g)) {
      const cls = m[1].split(/\s+/);
      if (cls.includes("w-full") && cls.includes("text-left")) offenders.push(`${rel}: ${m[1].slice(0, 60)}`);
    }
  }
  expect(offenders).toEqual([]);
});

test("the menus' rows are the compact row's height, set in the primitive", () => {
  expect(read("ui/dropdown-menu.tsx")).toMatch(/const ITEM_BASE =\s*\n?\s*"[^"]*min-h-row-compact[^"]*"/);
});
