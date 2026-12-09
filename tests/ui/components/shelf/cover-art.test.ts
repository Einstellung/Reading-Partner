// A book's cover binding (src/ui/components/shelf/cover-art.ts): the same for
// the same book every time, spread over all six, and the file name's noise left
// off. Run: bun test.

import { expect, test } from "bun:test";
import { bindingToneClass, coverBinding } from "../../../../src/ui/components/shelf/cover-art";

test("a book wears the same binding every time, and the shelf uses all six", () => {
  const bindings = new Set<number>();
  for (let i = 0; i < 60; i++) {
    const name = `Volume ${i} of the series.pdf`;
    const b = coverBinding(name);
    expect(coverBinding(name)).toBe(b);
    expect(b).toBeGreaterThanOrEqual(1);
    expect(b).toBeLessThanOrEqual(6);
    bindings.add(b);
  }
  expect(bindings.size).toBe(6);
});

test("the binding follows the cleaned title, not the file's extension or where it came from", () => {
  expect(coverBinding("Deep Learning (z-lib.org).pdf")).toBe(coverBinding("Deep Learning.epub"));
  expect(coverBinding("attention_is_all_you_need.pdf")).toBe(coverBinding("attention is all you need.pdf"));
});

test("a binding's tone is its tokens, nothing raw", () => {
  expect(bindingToneClass(3)).toBe("bg-(--cover-3-bg) text-(--cover-3-ink)");
});
