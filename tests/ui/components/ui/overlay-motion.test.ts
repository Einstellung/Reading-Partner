// How the overlays come and go (ui/overlay.tsx OVERLAY_MOTION) and how a
// button presses (ui/button.tsx), read off the class strings.
//
// Run: bun test.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cn } from "../../../../src/ui/components/lib/utils";
import { buttonVariants } from "../../../../src/ui/components/ui/button";
import { OVERLAY_MOTION } from "../../../../src/ui/components/ui/overlay";

const styles = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../../src/styles.css"),
  "utf8",
);

const classes = (s: string) => s.split(/\s+/);

test("every overlay motion stops under reduced motion, in both states", () => {
  // A bare motion-reduce:animate-none loses to data-[state=open]:animate-in:
  // the attribute makes that selector the more specific of the two.
  for (const value of Object.values(OVERLAY_MOTION)) {
    expect(classes(value)).toContain("motion-reduce:data-[state=open]:animate-none");
    expect(classes(value)).toContain("motion-reduce:data-[state=closed]:animate-none");
  }
});

test("boxes enter on a spring and leave on the exit curve", () => {
  for (const shape of ["centered", "anchored"] as const) {
    const c = classes(OVERLAY_MOTION[shape]);
    expect(c).toContain("data-[state=open]:overlay-enter-spring");
    expect(c).toContain("data-[state=open]:zoom-in-96");
    expect(c).toContain("data-[state=closed]:overlay-exit");
  }
  const sheet = classes(OVERLAY_MOTION.sheet);
  expect(sheet).toContain("data-[state=open]:sheet-enter-spring");
  expect(sheet).toContain("data-[state=closed]:sheet-exit");
  // Opaque while it slides, so the page does not show through it.
  expect(sheet).not.toContain("data-[state=open]:fade-in-0");
});

test("the full-screen page only fades", () => {
  // It is not portalled and holds fixed overlays of its own: a transform on it
  // would become their containing block for as long as it ran.
  expect(OVERLAY_MOTION.page).not.toMatch(/zoom-|slide-|translate|scale/);
});

test("the spring entrances are declared and honour reduced motion", () => {
  for (const name of ["overlay-enter-spring", "sheet-enter-spring"]) {
    const start = styles.indexOf(`@utility ${name} {`);
    expect(start).toBeGreaterThan(-1);
    const body = styles.slice(start, styles.indexOf("\n}\n", start));
    expect(body).toContain("var(--duration-spring)");
    expect(body).toContain("prefers-reduced-motion: reduce");
  }
});

test("every button variant presses on the shared spring", () => {
  const base = classes(buttonVariants({ variant: "ghost", size: "icon" }));
  expect(base).toContain("press-spring");
  expect(base).toContain("transition-spring");
});

test("a call site's own transition replaces the spring one", () => {
  expect(classes(cn("transition-spring press-spring", "transition-opacity"))).toEqual([
    "press-spring",
    "transition-opacity",
  ]);
});
