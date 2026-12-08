// The reader bar while a conversation fills the page under it: one way back
// on the left, the delete on the right, no sidebar key, no reading tools, no
// book-level entry and no "More".
//
// Run: bun test.
import { afterEach, expect, test } from "bun:test";
import { useDom } from "../../../support/dom";
import type { ReaderBarConversation } from "../../../../src/ui/components/reader/ReaderTopBar";

const { cleanup, fireEvent, render } = await useDom();
// After the window: the overflow menu and the delete's dialog are Radix portals
// (tests/support/dom.ts).
const { default: ReaderTopBar } = await import("../../../../src/ui/components/reader/ReaderTopBar");
afterEach(cleanup);

function bar(conversation: ReaderBarConversation | null) {
  return render(
    <ReaderTopBar
      view={{ current: null }}
      stats={null}
      viewReady
      sidebarOpen={false}
      sidebarBusy
      onToggleSidebar={() => {}}
      onCloseReader={() => {}}
      status=""
      tool={{ type: "none", color: "#ffd400" }}
      onToolChange={() => {}}
      onOpenBookThread={() => {}}
      gate={{ aiPen: null, bookThread: null }}
      onOpenSettings={() => {}}
      settingsAlert={false}
      companionShown
      conversation={conversation}
    />,
  ).container;
}

const labels = (root: HTMLElement) => [...root.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));

test("over the page the bar carries the reading tools and no conversation doors", () => {
  const root = bar(null);
  // The way out is named for the screen the book came from (base/shell-origin.ts).
  expect(labels(root)).toContain("Open panel");
  expect(labels(root)).toContain("Back to Today");
  expect(labels(root)).toContain("Learn this book with AI");
  expect(labels(root)).toContain("More");
  expect(labels(root)).not.toContain("Delete conversation");
  // The busy dot rides the sidebar glyph, not the full-height hit area.
  const dot = root.querySelector('button[aria-label="Open panel"] span.relative > span.absolute');
  expect(dot).not.toBeNull();
});

test("over a conversation the bar carries its way back and its delete only", () => {
  const back: true[] = [];
  const root = bar({ back: { label: "Back to reading", detail: "p.37", onClick: () => void back.push(true) }, onDelete: () => {} });
  expect(labels(root)).toEqual(["Back to reading", "Delete conversation"]);
  const button = root.querySelector<HTMLButtonElement>('button[aria-label="Back to reading"]')!;
  expect(button.textContent).toContain("p.37");
  fireEvent.click(button);
  expect(back).toEqual([true]);
});

test("a conversation with nothing to delete gets no trash", () => {
  const root = bar({ back: { label: "Back to the lesson", onClick: () => {} } });
  expect(labels(root)).toEqual(["Back to the lesson"]);
});
