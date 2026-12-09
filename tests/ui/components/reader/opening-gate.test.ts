import { expect, test } from "bun:test";

// The opening gate is pure; the transitions themselves are covered in
// base/shell-motion-foundation.test.ts, which already loads react-dom.
import { createOpeningGate } from "../../../../src/ui/components/reader/opening-gate";

function gate() {
  const log: string[] = [];
  const g = createOpeningGate(
    (path, name) => log.push(`show ${path} ${name}`),
    (name) => log.push(`plain ${name}`),
  );
  return { g, log };
}

test("a book opened from its cover grows on the first name, without waiting for the pane", () => {
  const { g, log } = gate();
  g.opening("/a.pdf");
  g.title("A");
  expect(log).toEqual(["show /a.pdf A"]);
  expect(g.current()).toBe("/a.pdf");
  // The second name, once the pane is mounted, is dropped: put up plainly it
  // could commit the reader before the transition has taken its old picture.
  g.title("A");
  expect(log).toEqual(["show /a.pdf A"]);
  // Another book in its place is a plain change.
  g.title("B");
  expect(log).toEqual(["show /a.pdf A", "plain B"]);
});

test("a book opened from elsewhere is a plain change", () => {
  const { g, log } = gate();
  g.title("Shared");
  expect(log).toEqual(["plain Shared"]);
  expect(g.current()).toBeNull();
});

test("the way back knows the book being opened before its name is up", () => {
  const { g } = gate();
  g.opening("/a.pdf");
  expect(g.current()).toBe("/a.pdf");
});

test("after a close the next plain open has no cover to go back into", () => {
  const { g, log } = gate();
  g.opening("/a.pdf");
  g.title("A");
  expect(g.current()).toBe("/a.pdf");
  g.title(null);
  g.title("From a citation");
  expect(g.current()).toBeNull();
  expect(log).toEqual(["show /a.pdf A", "plain null", "plain From a citation"]);
});

test("canceling an aborted cover open clears the pending path before the next plain open", () => {
  const { g, log } = gate();
  g.opening("/missing.pdf");
  g.cancel();
  expect(g.current()).toBeNull();
  g.title("From a citation");
  expect(log).toEqual(["plain From a citation"]);
  expect(g.current()).toBeNull();
});
