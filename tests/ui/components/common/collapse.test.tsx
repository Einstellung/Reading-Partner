// Unit contract for smooth CSS Grid Collapse disclosure primitive.
// Run: bun test.

import { afterEach, expect, test } from "bun:test";
import { Collapse } from "../../../../src/ui/components/common/Collapse";
import { useDom } from "../../../support/dom";

const { cleanup, render } = await useDom();
afterEach(cleanup);

test("toggles grid-rows and opacity cleanly while guarding reduced motion", () => {
  const { container, rerender } = render(
    <Collapse id="panel" open={false}>
      <div>Hidden body</div>
    </Collapse>,
  );

  const outer = container.querySelector("#panel") as HTMLElement;
  expect(outer).not.toBeNull();
  expect(outer.className).toContain("grid-rows-[0fr]");
  expect(outer.className).toContain("opacity-0");
  expect(outer.className).toContain("motion-reduce:transition-none");
  expect(outer.getAttribute("aria-hidden")).toBe("true");
  expect(outer.textContent).toBe("Hidden body");

  rerender(
    <Collapse id="panel" open>
      <div>Hidden body</div>
    </Collapse>,
  );
  expect(outer.className).toContain("grid-rows-[1fr]");
  expect(outer.className).toContain("opacity-100");
  expect(outer.getAttribute("aria-hidden")).toBeNull();
});

test("lazy mode defers child mount until first open and keeps content for smooth close", () => {
  const { container, rerender } = render(
    <Collapse id="lazy-panel" open={false} lazy>
      <span>Deferred child</span>
    </Collapse>,
  );
  const outer = container.querySelector("#lazy-panel") as HTMLElement;
  expect(outer.textContent).toBe("");

  rerender(
    <Collapse id="lazy-panel" open lazy>
      <span>Deferred child</span>
    </Collapse>,
  );
  expect(outer.textContent).toBe("Deferred child");

  rerender(
    <Collapse id="lazy-panel" open={false} lazy>
      <span>Deferred child</span>
    </Collapse>,
  );
  expect(outer.textContent).toBe("Deferred child");
  expect(outer.className).toContain("grid-rows-[0fr]");
});
