import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cn, TYPE_SCALE } from "../../../../src/ui/components/lib/utils";

const styles = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../../src/styles.css"),
  "utf8",
);

test("every registered type-scale step exists as a --text-* token", () => {
  for (const step of TYPE_SCALE) expect(styles).toContain(`--text-${step}:`);
});

test("a type-scale size and a text colour survive together", () => {
  for (const step of TYPE_SCALE) {
    const out = cn(`text-${step}`, "text-muted-foreground").split(" ");
    expect(out).toContain(`text-${step}`);
    expect(out).toContain("text-muted-foreground");
  }
});

test("a later size replaces an earlier one, scale or arbitrary", () => {
  expect(cn("text-ui", "text-caption")).toBe("text-caption");
  expect(cn("text-[13px]", "text-ui")).toBe("text-ui");
  expect(cn("text-sm", "text-body")).toBe("text-body");
});
