import { expect, test } from "bun:test";

import { PAGE_FRAME } from "../../../../src/reading/engine/page-frame";
import { deskStyle } from "../../../../src/reading/epub/paged/reader-view";

test("the column is sheets on the desk", () => {
  expect(deskStyle("vertical")).toEqual({
    backgroundColor: PAGE_FRAME.background,
    backgroundImage: "none",
    backgroundBlendMode: "normal",
  });
});

test("the flip paints the desk as the paper, tint and all", () => {
  const s = deskStyle("paged");
  expect(s.backgroundColor).toBe(PAGE_FRAME.pageBackground);
  expect(s.backgroundImage).toContain("var(--page-wash, transparent)");
  expect(s.backgroundBlendMode).toBe("multiply");
});
