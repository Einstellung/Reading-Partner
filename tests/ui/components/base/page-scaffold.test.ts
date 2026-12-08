// The page skeleton's bands (src/ui/components/base/page-scaffold.ts,
// docs/ui/1023): the header and the nav stand outside the one scroller, and the
// nav is a column beside the content from lg without position: sticky.
// Run: bun test.

import { expect, test } from "bun:test";
import { PAGE_NAV_LIST, pageScaffoldClasses } from "../../../../src/ui/components/base/page-scaffold";
import { PAGE_FRAME, PAGE_TOP } from "../../../../src/ui/components/base/page-layout";

const withNav = pageScaffoldClasses({ nav: true, scroll: true });
const plain = pageScaffoldClasses({ nav: false, scroll: true });
const filled = pageScaffoldClasses({ nav: true, scroll: false });

test("only the content scrolls; the root, header and body do not", () => {
  for (const c of [withNav, plain]) {
    expect(c.content).toContain("overflow-y-auto");
    for (const band of [c.root, c.header, c.body, c.navBand]) expect(band).not.toMatch(/overflow-(y-)?(auto|scroll)/);
  }
});

test("nothing in the skeleton is sticky", () => {
  for (const c of [withNav, plain, filled]) {
    expect(Object.values(c).join(" ")).not.toContain("sticky");
  }
  expect(PAGE_NAV_LIST).not.toContain("sticky");
});

test("the header and the content share the one page column", () => {
  expect(withNav.header).toContain(PAGE_FRAME);
  expect(withNav.frame).toContain(PAGE_FRAME);
  expect(withNav.navFrame).toContain(PAGE_FRAME);
});

test("from lg the nav lies over the body and the content stands right of it", () => {
  expect(withNav.navBand).toContain("lg:absolute");
  expect(withNav.column).toContain("lg:pl-page-nav-room");
  expect(plain.column).not.toContain("page-nav");
  expect(PAGE_NAV_LIST).toContain("lg:w-page-nav");
  expect(PAGE_NAV_LIST).toContain("lg:flex-col");
});

test("below lg the nav is a row of chips in the flow, scrolling sideways", () => {
  expect(withNav.navBand).not.toMatch(/(^| )absolute/);
  expect(PAGE_NAV_LIST).toMatch(/(^| )flex-row/);
  expect(PAGE_NAV_LIST).toMatch(/(^| )overflow-x-auto/);
});

test("a section that scrolls inside itself gets a column that fills and does not scroll", () => {
  expect(filled.content).toContain("overflow-hidden");
  expect(filled.content).not.toContain("overflow-y-auto");
  expect(filled.column).toContain("flex-1");
  expect(filled.measure).toContain("flex-1");
});

test("a page's own measure sits inside the nav's room, never on the same element", () => {
  // A max width on the padded column would count the nav's room against it:
  // Settings' 660px panel came out 404px wide that way.
  expect(withNav.measure).not.toContain("page-nav");
  expect(withNav.column).not.toContain("max-w");
});

test("a page without a header band takes the page's top margin on its scrolling column", () => {
  const headed = pageScaffoldClasses({ nav: false, scroll: true });
  const bare = pageScaffoldClasses({ nav: false, scroll: true, head: false });
  expect(headed.header).toContain(PAGE_TOP);
  expect(headed.frame).not.toContain(PAGE_TOP);
  expect(bare.frame).toContain(PAGE_TOP);
});
