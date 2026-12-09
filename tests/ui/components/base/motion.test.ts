import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STAGGER_CAP, staggerIndex, staggerStyle } from "../../../../src/ui/components/base/motion";

const styles = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../../src/styles.css"),
  "utf8",
);

test("stagger index is clamped to [0, cap] and floored", () => {
  expect(staggerIndex(0)).toBe(0);
  expect(staggerIndex(3)).toBe(3);
  expect(staggerIndex(2.7)).toBe(2);
  expect(staggerIndex(-1)).toBe(0);
  expect(staggerIndex(Number.NaN)).toBe(0);
  expect(staggerIndex(500)).toBe(STAGGER_CAP);
  expect(staggerIndex(7, 4)).toBe(4);
});

test("stagger style writes the --i custom property", () => {
  expect(staggerStyle(4)).toEqual({ "--i": 4 } as never);
  expect(staggerStyle(99)).toEqual({ "--i": STAGGER_CAP } as never);
});

test("every motion utility the components use is declared and honours reduced motion", () => {
  for (const name of ["transition-spring", "animate-rise", "animate-cover-in", "animate-screen-in"]) {
    const start = styles.indexOf(`@utility ${name} {`);
    expect(start).toBeGreaterThan(-1);
    const body = styles.slice(start, styles.indexOf("\n}\n", start));
    expect(body).toContain("prefers-reduced-motion: reduce");
  }
  expect(styles).toContain("@utility press-spring {");
});

test("springs fall back to a cubic curve where linear() is unsupported", () => {
  expect(styles).toMatch(/--spring-curve: cubic-bezier\(/);
  expect(styles).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\)/);
  expect(styles).toContain("--ease-spring: var(--spring-curve);");
});
