import { expect, test } from "bun:test";

import {
  SCROLL_INTENT_PX,
  TAP_MAX_MS,
  TAP_SLOP_PX,
  isMiddleTapZone,
  nextChromeShown,
  readerChromeClass,
  shouldTapToggleChrome,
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

test("the band passes presses through, clears the top safe area, and fades away when hidden", () => {
  expect(readerChromeClass(true)).toContain("pointer-events-none");
  expect(readerChromeClass(true)).toContain("top-safe");
  expect(readerChromeClass(true)).toContain("opacity-100");
  expect(readerChromeClass(true)).not.toContain("[&_*]:pointer-events-none!");
  expect(readerChromeClass(false)).toContain("opacity-0");
  expect(readerChromeClass(false)).toContain("[&_*]:pointer-events-none!");
  expect(readerChromeClass(false)).toContain("motion-reduce:transition-none");
});

test("over a lesson the bar stands above the cover, as it did before it floated", () => {
  expect(readerChromeClass(true)).toContain("z-10");
  expect(readerChromeClass(true, "z-[60]")).toContain("z-[60]");
  expect(readerChromeClass(true, "z-[60]")).not.toContain("z-10");
});

test("middle tap toggles chrome on touch unless held, turn hides it, live call pins it", () => {
  expect(nextChromeShown(true, { kind: "middle-tap" }, touch)).toBe(false);
  expect(nextChromeShown(false, { kind: "middle-tap" }, touch)).toBe(true);
  expect(nextChromeShown(true, { kind: "middle-tap" }, held)).toBe(true);
  expect(nextChromeShown(true, { kind: "turn" }, touch)).toBe(false);
  expect(nextChromeShown(true, { kind: "turn" }, held)).toBe(true);
  expect(nextChromeShown(false, { kind: "call-live" }, touch)).toBe(true);
});

test("middle tap zone keeps outer 28% edges for page turns", () => {
  const rect = { left: 100, width: 1000 };
  expect(isMiddleTapZone(380, rect)).toBe(false);
  expect(isMiddleTapZone(381, rect)).toBe(true);
  expect(isMiddleTapZone(600, rect)).toBe(true);
  expect(isMiddleTapZone(819, rect)).toBe(true);
  expect(isMiddleTapZone(820, rect)).toBe(false);
});

test("stationary finger and Apple Pencil middle taps toggle chrome except under ink pen or content actions", () => {
  const base = {
    pointerType: "touch",
    dx: 0,
    dy: 0,
    durationMs: 120,
    toolType: "none",
    inMiddleZone: true,
    hadOverlayAtDown: false,
    handledByContent: false,
    interactiveTarget: false,
  };
  expect(shouldTapToggleChrome(base)).toBe(true);
  expect(shouldTapToggleChrome({ ...base, pointerType: "pen", toolType: "none" })).toBe(true);
  expect(shouldTapToggleChrome({ ...base, pointerType: "pen", toolType: "navlock" })).toBe(true);
  expect(shouldTapToggleChrome({ ...base, pointerType: "pen", toolType: "highlight" })).toBe(true);
  expect(shouldTapToggleChrome({ ...base, pointerType: "pen", toolType: "ink" })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, pointerType: "mouse" })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, dx: TAP_SLOP_PX + 1 })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, durationMs: TAP_MAX_MS })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, inMiddleZone: false })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, hadOverlayAtDown: true })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, handledByContent: true })).toBe(false);
  expect(shouldTapToggleChrome({ ...base, interactiveTarget: true })).toBe(false);
});
