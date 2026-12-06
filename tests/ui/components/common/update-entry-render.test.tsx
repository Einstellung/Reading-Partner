// The desktop Update pill (docs/76), pinned by a static render: nothing until a
// check finds a version, then "Update", then the download's percentage. The
// dialog is closed in a static render, so only the pill shows. Run: bun test.

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import UpdateEntry from "../../../../src/ui/components/common/UpdateEntry";
import type { UpdateState } from "../../../../src/platform/app/update-policy";

const render = (update: UpdateState) => renderToStaticMarkup(<UpdateEntry update={update} onUpdate={() => {}} />);

test("nothing renders without a newer version", () => {
  expect(render({ kind: "none" })).toBe("");
});

test("an available version is an Update pill named with the version", () => {
  const html = render({ kind: "available", version: "0.31.0" });
  expect(html).toContain('title="Update to v0.31.0"');
  expect(html).toContain("Update</button>");
});

test("a download shows its percentage, or a plain label without a size", () => {
  expect(render({ kind: "downloading", version: "0.31.0", received: 45, total: 100 })).toContain("Updating 45%");
  expect(render({ kind: "downloading", version: "0.31.0", received: 45, total: null })).toContain("Updating…");
  expect(render({ kind: "installing", version: "0.31.0" })).toContain("Updating…");
});
