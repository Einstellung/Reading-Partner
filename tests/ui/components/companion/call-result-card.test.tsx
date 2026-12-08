// A result opened on screen during a call is markdown with math, drawn by the
// chat's renderer; the page citations in it have nowhere to go and are dropped.
// Run: scripts/t.sh tests/ui/components/companion/call-result-card.test.tsx

import { afterEach, expect, test } from "bun:test";

import { useDom } from "../../../support/dom";

const { cleanup, render, waitFor } = await useDom();

const { CallResultCards } = await import("../../../../src/ui/components/companion/CallResultCard");

afterEach(cleanup);

const TEXT = [
  "The **eigenvalue** $\\lambda$ satisfies the equation [p.23]:",
  "",
  "$$",
  "\\det(A - \\lambda I) = 0",
  "$$",
  "",
  "- first root",
  "- second root [pp. 4-5]",
].join("\n");

test("the result is rendered as markdown with KaTeX, citations dropped", async () => {
  const view = render(<CallResultCards cards={[{ number: 1, text: TEXT }]} onClose={() => {}} />);
  await view.findByText("eigenvalue");
  await waitFor(() => expect(view.container.querySelector(".katex-display")).toBeTruthy());
  const html = view.container.innerHTML;
  expect(view.container.querySelector("strong")?.textContent).toBe("eigenvalue");
  expect(view.container.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
  expect(view.container.querySelectorAll("li").length).toBe(2);
  expect(html).not.toContain("[p.23]");
  expect(html).not.toContain("[pp. 4-5]");
  expect(html).not.toContain("$$");
});
