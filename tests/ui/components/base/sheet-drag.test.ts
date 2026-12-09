// Pure geometry and velocity math for bottom-sheet rubber-band drag and dismiss.
// Run: bun test.

import { expect, test } from "bun:test";
import { applySheetResistance, shouldDismissSheet } from "../../../../src/ui/components/base/sheet-drag";

test("downward drag tracks 1:1 while upward pull applies rubber-band damping", () => {
  expect(applySheetResistance(0)).toBe(0);
  expect(applySheetResistance(64)).toBe(64);
  expect(applySheetResistance(180)).toBe(180);

  const slightUp = applySheetResistance(-20);
  expect(slightUp).toBeLessThan(0);
  expect(slightUp).toBeGreaterThan(-20);

  // Even extreme upward drag is clamped softly under 28px.
  expect(applySheetResistance(-400)).toBe(-28);
});

test("dismiss triggers by travel fraction/cap or velocity flick", () => {
  // 35% of 300px is 105px; below it with zero velocity stays open.
  expect(shouldDismissSheet(90, 0, 300)).toBe(false);
  expect(shouldDismissSheet(110, 0, 300)).toBe(true);

  // Tall sheets cap distance threshold at 140px.
  expect(shouldDismissSheet(135, 0, 600)).toBe(false);
  expect(shouldDismissSheet(145, 0, 600)).toBe(true);

  // Fast downward flick past 24px dismisses even with short travel.
  expect(shouldDismissSheet(32, 0.72, 600)).toBe(true);
  // Small jitter with high velocity does not accidentally dismiss.
  expect(shouldDismissSheet(12, 0.9, 600)).toBe(false);
});
