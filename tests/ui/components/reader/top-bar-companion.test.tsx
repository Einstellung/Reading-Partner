// The reader's top bar carries no switch for the companion: not in the bar and
// not in the "More" menu. The one switch is Settings > Features (docs/68).
//
// Run: bun test.
import { afterEach, expect, test } from "bun:test";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();
// After the window: the bar's overflow menu is a Radix portal, so importing it
// pulls react-dom in, and react-dom decides once whether it is in a browser
// (tests/support/dom.ts).
const { default: ReaderTopBar } = await import("../../../../src/ui/components/reader/ReaderTopBar");
afterEach(cleanup);

function bar(companionShown: boolean) {
  return render(
    <ReaderTopBar
      view={{ current: null }}
      stats={null}
      viewReady={false}
      sidebarOpen={false}
      sidebarBusy={false}
      onToggleSidebar={() => {}}
      onCloseReader={() => {}}
      status=""
      tool={{ type: "none", color: "#ffd400" }}
      onToolChange={() => {}}
      onOpenBookThread={() => {}}
      gate={{ aiPen: null, bookThread: null }}
      onOpenSettings={() => {}}
      settingsAlert={false}
      companionShown={companionShown}
    />,
  );
}

test("the bar carries no switch of its own for the companion", () => {
  const view = bar(true);

  expect(view.container.querySelector("img")).toBeNull();
  expect(view.container.innerHTML).not.toContain("Kris");
});

test("the More menu has no companion row, whether the companion is out or not", () => {
  for (const shown of [true, false]) {
    const view = bar(shown);
    const more = view.container.querySelector<HTMLButtonElement>('button[aria-label^="More"]');
    fireEvent.click(more as HTMLButtonElement);

    const rows = [...document.body.querySelectorAll<HTMLElement>("[role^='menuitem']")];
    expect(rows.some((el) => el.textContent?.includes("Paged flip"))).toBe(true);
    expect(rows.some((el) => el.textContent?.includes("Kris"))).toBe(false);
    cleanup();
  }
});
