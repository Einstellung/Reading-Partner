// The demo's touch emulation (docs/platform/726, "设备预览"): every pointer and
// hover query answers as a touch-only device, and nothing else is touched.
import { describe, expect, test } from "bun:test";
import { ALWAYS, NEVER, rewriteRules, touchQuery, wantsTouch } from "../../src/demo/touch";

describe("touchQuery", () => {
  test.each([
    ["(pointer: coarse)", ALWAYS],
    ["(pointer: fine)", NEVER],
    ["(pointer: none)", NEVER],
    ["(pointer)", ALWAYS],
    ["(any-pointer: coarse)", ALWAYS],
    ["(any-pointer: fine)", NEVER],
    ["(hover: hover)", NEVER],
    ["(hover: none)", ALWAYS],
    ["(hover)", NEVER],
    ["(any-hover: hover)", NEVER],
    ["(any-hover: none)", ALWAYS],
  ])("%s", (query, answer) => {
    expect(touchQuery(query)).toBe(answer);
  });

  test("tolerates spacing and case", () => {
    expect(touchQuery("( Pointer :COARSE )")).toBe(ALWAYS);
    expect(touchQuery("(hover:hover)")).toBe(NEVER);
  });

  test("rewrites only the pointer features of a compound query", () => {
    expect(touchQuery("(min-width: 640px) and (hover: hover)")).toBe(`(min-width: 640px) and ${NEVER}`);
    expect(touchQuery("not all and (pointer: fine), print")).toBe(`not all and ${NEVER}, print`);
  });

  test("leaves other queries alone", () => {
    for (const q of ["(prefers-reduced-motion: reduce)", "(min-width: 1024px)", "print"]) {
      expect(touchQuery(q)).toBe(q);
    }
  });
});

describe("rewriteRules", () => {
  test("reaches @media rules inside layers, nesting and imports", () => {
    const inner = { media: { mediaText: "(hover: hover)" } };
    const nested = { cssRules: [{ cssRules: [{ media: { mediaText: "(pointer: coarse)" } }] }] };
    const imported = { styleSheet: { cssRules: [{ media: { mediaText: "(any-pointer: fine)" } }] } };
    const untouched = { media: { mediaText: "(min-width: 640px)" } };
    const rules = [{ cssRules: [inner] }, nested, imported, untouched];
    expect(rewriteRules(rules)).toBe(3);
    expect(inner.media.mediaText).toBe(NEVER);
    expect(nested.cssRules[0].cssRules[0].media.mediaText).toBe(ALWAYS);
    expect(imported.styleSheet.cssRules[0].media.mediaText).toBe(NEVER);
    expect(untouched.media.mediaText).toBe("(min-width: 640px)");
    // A second pass finds nothing left to change.
    expect(rewriteRules(rules)).toBe(0);
  });
});

test("wantsTouch reads ?touch=1 only", () => {
  expect(wantsTouch("?touch=1")).toBe(true);
  expect(wantsTouch("?shell=phone&touch=1")).toBe(true);
  expect(wantsTouch("?touch=0")).toBe(false);
  expect(wantsTouch("")).toBe(false);
});
