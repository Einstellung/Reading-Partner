// The topic's section nav, pinned by a static render: four rows in order, each
// a ListRow of the page-section density (a 44px target under a finger), and the
// open one marked. The sections themselves are in topic-nav.test.ts. Run: bun test.

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import TopicNav from "../../../../src/ui/components/library/topic/TopicNav";

const html = renderToStaticMarkup(<TopicNav section="materials" onSelect={() => {}} />);

test("the four sections read as text in order", () => {
  expect(html.indexOf(">Materials<")).toBeGreaterThan(-1);
  expect(html.indexOf(">Retell<")).toBeGreaterThan(html.indexOf(">Materials<"));
  expect(html.indexOf(">Rehearsal<")).toBeGreaterThan(html.indexOf(">Retell<"));
  expect(html.indexOf(">AI observations<")).toBeGreaterThan(html.indexOf(">Rehearsal<"));
});

test("the open section is the current one, and the only lit row", () => {
  expect(html.match(/aria-current="page"/g)?.length).toBe(1);
  expect(html.match(/data-selected=""/g)?.length).toBe(1);
});

test("every section is a page-section row, a compact row's height below lg", () => {
  expect(html.match(/data-density="section"/g)?.length).toBe(4);
  expect(html.match(/min-h-row-compact/g)?.length).toBe(4);
});

test("the open section is lit by fill, not by the green", () => {
  expect(html).not.toContain("accent-line");
});
