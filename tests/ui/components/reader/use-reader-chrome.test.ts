import { expect, test } from "bun:test";

import {
  SCROLL_INTENT_PX,
  nextChromeShown,
  readerChromeClass,
} from "../../../../src/ui/components/reader/use-reader-chrome";

const free = { held: false, canHover: true };
const held = { held: true, canHover: true };
const touch = { held: false, canHover: false };

test("reading on puts the bar away; scrolling back brings it", () => {
  expect(nextChromeShown(true, { kind: "scroll", delta: 40 }, free)).toBe(false);
  expect(nextChromeShown(false, { kind: "scroll", delta: -40 }, free)).toBe(true);
  expect(nextChromeShown(false, { kind: "scroll", delta: -40 }, touch)).toBe(true);
});

test("a hand resting on the trackpad is not a scroll", () => {
  expect(nextChromeShown(true, { kind: "scroll", delta: SCROLL_INTENT_PX - 1 }, free)).toBe(true);
  expect(nextChromeShown(false, { kind: "scroll", delta: -(SCROLL_INTENT_PX - 1) }, free)).toBe(false);
});

test("the pointer brings it and rest puts it away, only where a pointer hovers", () => {
  expect(nextChromeShown(false, { kind: "pointer-move" }, free)).toBe(true);
  expect(nextChromeShown(true, { kind: "idle" }, free)).toBe(false);
  expect(nextChromeShown(true, { kind: "idle" }, touch)).toBe(true);
  expect(nextChromeShown(false, { kind: "pointer-move" }, touch)).toBe(false);
});

test("held (pointer over it, a menu open, focus inside) it stays", () => {
  expect(nextChromeShown(true, { kind: "idle" }, held)).toBe(true);
  expect(nextChromeShown(true, { kind: "scroll", delta: 40 }, held)).toBe(true);
});

test("Tab always brings it, so the keyboard can reach it", () => {
  expect(nextChromeShown(false, { kind: "tab" }, touch)).toBe(true);
});

test("the band passes presses through and fades away when hidden", () => {
  expect(readerChromeClass(true)).toContain("pointer-events-none");
  expect(readerChromeClass(true)).toContain("opacity-100");
  expect(readerChromeClass(false)).toContain("opacity-0");
  expect(readerChromeClass(false)).toContain("motion-reduce:transition-none");
});

test("over a lesson the bar stands above the cover, as it did before it floated", () => {
  expect(readerChromeClass(true)).toContain("z-10");
  expect(readerChromeClass(true, "z-[60]")).toContain("z-[60]");
  expect(readerChromeClass(true, "z-[60]")).not.toContain("z-10");
});
