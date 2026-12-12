import { expect, test } from "bun:test";
import { pdfFocusCache, visiblePdfExcerpts } from "../../../src/reading/engine/pdf-reading-focus";
import { selectedOnScreen } from "../../../src/reading/engine/reading-focus";

test("PDF focus keeps short equations and drops lines outside the current viewport", () => {
  const page = { left: 10, right: 90, top: -30, bottom: 210 };
  const view = { left: 0, right: 100, top: 0, bottom: 100 };
  expect(visiblePdfExcerpts([[
    { box: { left: 6, right: 20, top: 4, bottom: 12 }, text: "Previous paragraph line" },
    { box: { left: 6, right: 20, top: 18, bottom: 22 }, text: "y=x²" },
    { box: { left: 6, right: 20, top: 64, bottom: 70 }, text: "Below the screen" },
    { box: { left: 47, right: 55, top: 24, bottom: 28 }, text: "Outside the zoomed viewport" },
  ]], page, 2, view)).toEqual(["y=x²"]);
  expect(selectedOnScreen({
    text: "Selection on the previous page",
    rects: [{ left: 1, top: -30, width: 20, height: 10 }],
  }, view)).toBe("");
});

test("PDF prefetch drops old queued pages when the view turns", async () => {
  const request: number[] = [];
  let finish = (_: string) => {};
  const cache = pdfFocusCache((page) => {
    request.push(page);
    return new Promise<string>((resolve) => { finish = resolve; });
  });
  cache.prepare([1, 2, 3]);
  cache.prepare([12]);
  expect(request).toEqual([1]);
  finish("previous visible page");
  await Bun.sleep(0);
  expect(request).toEqual([1, 12]);
  expect(cache.get(12)).toBeUndefined();
  finish("new visible page");
  await Bun.sleep(0);
  expect(cache.get(12)).toBe("new visible page");
});
