import { expect, test } from "bun:test";
import {
  registerReadingFocus,
  snapshotReadingFocus,
} from "../../../../src/soul/voice/live/reading-focus";
import { formatReadingFocus } from "../../../../src/ui/components/reader/use-reading-focus";

test("reads the current page for each turn and releases the reader on exit", () => {
  expect(snapshotReadingFocus()).toBeNull();
  let pageIndex = 3;
  const read = () => formatReadingFocus({ pageIndex, excerpts: ["E = mc²"] }, null);
  const releaseOld = registerReadingFocus(read);
  const release = registerReadingFocus(read);
  try {
    releaseOld();
    expect(snapshotReadingFocus()).toContain("Page 4.");
    expect(snapshotReadingFocus()).toContain("E = mc²");
    pageIndex = 4;
    expect(snapshotReadingFocus()).toContain("Page 5.");
  } finally {
    release();
  }
  expect(snapshotReadingFocus()).toBeNull();
});

test("a torn-down view cannot break a speech turn", () => {
  const release = registerReadingFocus(() => { throw new Error("detached view"); });
  try {
    expect(snapshotReadingFocus()).toBeNull();
  } finally {
    release();
  }
});

test("puts the selected formula first and bounds quoted reference text", () => {
  const focus = formatReadingFocus({
    pageIndex: 8,
    selected: "  ∫₀¹ x² dx  ",
    excerpts: ["x=1", "文章😀\"\\</reading>".repeat(700), "更多内容".repeat(200)],
  }, null);
  expect(focus).toContain("Page 9.");
  expect(focus).toContain('Selected text: "∫₀¹ x² dx"\nVisible text: "x=1"');
  expect(focus).toContain("reference only");
  expect(focus).toContain("ask the reader");
  expect(focus).not.toContain("</reading>");
  expect(new TextEncoder().encode(focus ?? "").length).toBeLessThanOrEqual(1200);
});

test("a visible short equation survives when prose fills the prompt budget", () => {
  const excerpt = "A paragraph of surrounding prose. ".repeat(30);
  const focus = formatReadingFocus({
    pageIndex: 6,
    excerpts: [...Array<string>(10).fill(excerpt), "∇·E = ρ/ε₀"],
  }, null);
  expect(focus).toContain("∇·E = ρ/ε₀");
  expect(new TextEncoder().encode(focus ?? "").length).toBeLessThanOrEqual(1200);
});
