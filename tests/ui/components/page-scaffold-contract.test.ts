// Every top-level page wears base/PageScaffold (docs/ui/1023-栅格与节奏.md):
// a visible title that stands still (Today alone keeps its name for screen
// readers: its hero is its head), a section nav outside the scroller, and one
// scroller. Read off the source, in the style of primitive-contract: a page
// that goes back to its own `absolute inset-0 overflow-y-auto` column, a title
// for screen readers only, or a sticky nav is caught here.
//
// Run: bun test.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const COMPONENTS = join(dirname(fileURLToPath(import.meta.url)), "../../../src/ui/components");

function read(rel: string): string {
  return readFileSync(join(COMPONENTS, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

// Each page, and how many times it draws the scaffold: once per form of the
// page in the file (Topics and one topic share LibraryScreen). SettingsView
// draws it in SettingsPage, which SettingsDialog (the reader and the phone)
// renders; PhoneShelf draws it in ShelfPage, which both its lists render.
const PAGES: Record<string, number> = {
  "shelf/Vestibule.tsx": 1,
  "library/LibraryScreen.tsx": 2,
  "SettingsView.tsx": 1,
  "phone/PhoneHome.tsx": 1,
  "phone/PhoneShelf.tsx": 1,
};

test("every top-level page renders PageScaffold", () => {
  for (const [file, count] of Object.entries(PAGES)) {
    const source = read(file);
    expect(source).toMatch(/import PageScaffold(?:, \{[^}]*\})? from "\.{1,2}\/(?:\.\.\/)?base\/PageScaffold"/);
    expect([file, (source.match(/<PageScaffold\b/g) ?? []).length]).toEqual([file, count]);
  }
  expect((read("phone/PhoneShelf.tsx").match(/<ShelfPage\b/g) ?? []).length).toBe(2);
  expect(read("SettingsDialog.tsx")).toContain("<SettingsPage");
  expect(read("SettingsDialog.tsx")).not.toContain("<SettingsBody");
});

test("no page keeps its own scrolling column, hidden title or sticky nav", () => {
  for (const file of [...Object.keys(PAGES), "SettingsDialog.tsx", "library/topic/TopicNav.tsx"]) {
    const source = read(file);
    expect([file, /absolute inset-0[^"]*overflow-y-auto/.test(source)]).toEqual([file, false]);
    expect([file, /<h1 className="sr-only"/.test(source)]).toEqual([file, false]);
    expect([file, /\bsticky\b/.test(source)]).toEqual([file, false]);
  }
});

test("the section navs are the scaffold's nav list", () => {
  expect(read("SettingsView.tsx")).toContain("<TabsList className={PAGE_NAV_LIST}>");
  expect(read("library/topic/TopicNav.tsx")).toContain("<PageNav");
  expect(read("common/PageNav.tsx")).toContain("className={PAGE_NAV_LIST}");
});

test("the scaffold's title is a visible <h1> in the page column's type unless the page hides it", () => {
  const scaffold = read("base/PageScaffold.tsx");
  expect(scaffold).toContain("<h1 className={titleClass}>");
  expect(scaffold).toContain("PAGE_TITLE");
  // The one screen-reader-only title is behind titleHidden.
  expect((scaffold.match(/sr-only/g) ?? []).length).toBe(1);
  expect(scaffold).toMatch(/titleHidden \? \(\s*<h1 className="sr-only">/);
});

test("only Today hides its title: Topics, a topic and Settings show theirs", () => {
  const hiding = Object.keys(PAGES).filter((file) => /\btitleHidden\b/.test(read(file)));
  expect(hiding.sort()).toEqual(["phone/PhoneHome.tsx", "shelf/Vestibule.tsx"]);
});
