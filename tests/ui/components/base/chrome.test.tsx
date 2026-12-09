// The reader top bar's one control language (base/chrome.ts): the reading
// page with three frosted capsules floating over it, every control in them the same
// round button with the same spring press, and the bar's own state (the
// sidebar toggle's on state, the busy and alert dots, the status line) still
// drawn.
//
// Run: bun test.
import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { useDom } from "../../../support/dom";
import {
  BAR_CONTROL,
  BAR_CONTROL_ON,
  BAR_GROUP,
  GLASS_CHIP,
} from "../../../../src/ui/components/base/chrome";
import { cn } from "../../../../src/ui/components/lib/utils";
import { rememberShellOrigin, resetShellOrigin } from "../../../../src/ui/components/base/shell-origin";

const { cleanup, render } = await useDom();
const { default: ReaderTopBar } = await import("../../../../src/ui/components/reader/ReaderTopBar");
afterEach(cleanup);

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../../../src/ui/components");
const read = (path: string): string => readFileSync(join(SRC, path), "utf8");

function bar(over: { sidebarOpen?: boolean; sidebarBusy?: boolean; status?: string; settingsAlert?: boolean } = {}) {
  return render(
    <ReaderTopBar
      view={{ current: null }}
      stats={null}
      viewReady={false}
      sidebarOpen={over.sidebarOpen ?? false}
      sidebarBusy={over.sidebarBusy ?? false}
      onToggleSidebar={() => {}}
      onCloseReader={() => {}}
      status={over.status ?? ""}
      tool={{ type: "none", color: "#ffd400" }}
      onToolChange={() => {}}
      onOpenBookThread={() => {}}
      gate={{ aiPen: null, bookThread: null }}
      onOpenSettings={() => {}}
      settingsAlert={over.settingsAlert ?? false}
      companionShown={false}
    />,
  );
}

const classes = (el: Element | null | undefined) => new Set((el?.getAttribute("class") ?? "").split(/\s+/));

test("every control in the bar is the same round button with the spring press", () => {
  const view = bar();
  const buttons = [...view.container.querySelectorAll("button")];
  // Sidebar, Library, the two pens a mouse-only device gets, the book entry, More.
  expect(buttons.length).toBeGreaterThanOrEqual(5);
  for (const b of buttons) {
    const c = classes(b);
    expect(c.has("press-spring")).toBe(true);
    expect(c.has("transition-spring")).toBe(true);
    expect(c.has("rounded-full")).toBe(true);
    expect(c.has("coarse:h-11")).toBe(true);
    // Every glyph at one size.
    expect(b.querySelector("svg")?.getAttribute("width")).toBe("18");
  }
});

// The bar floats over the page: three capsules and no ground of its own, each
// capsule taking presses back from the click-through band around it.
test("the three groups are capsules floating over the page, with no ground", () => {
  const view = bar();
  const capsules = view.container.querySelectorAll(".bg-glass.rounded-full");
  expect(capsules).toHaveLength(3);
  for (const c of capsules) expect(classes(c).has("pointer-events-auto")).toBe(true);
  expect(view.container.querySelector(".bg-desk")).toBeNull();
});

// The way out is named for where it goes: the screen the book was opened from
// (base/shell-origin.ts), never a name that may not be the destination.
test("back is a chevron glyph named for the screen the book came from", () => {
  resetShellOrigin();
  const view = bar();
  const back = view.container.querySelector('button[aria-label="Back to Today"]');
  expect(back?.getAttribute("title")).toBe("Back to Today");
  expect(back?.querySelector("svg")).not.toBeNull();
  expect(back?.textContent).toBe("Today");
  expect(read("reader/ReaderTopBar.tsx")).not.toContain("‹");
  cleanup();

  rememberShellOrigin("topics");
  const fromTopics = bar();
  expect(fromTopics.container.querySelector('button[aria-label="Back to Topics"]')?.textContent).toBe("Topics");
  resetShellOrigin();
});

test("the sidebar toggle's on state, the busy dot, the alert dot and the status line are drawn", () => {
  const off = bar();
  const closed = off.container.querySelector('button[aria-label="Open panel"]');
  expect(closed?.getAttribute("aria-pressed")).toBe("false");
  expect(classes(closed).has("bg-background")).toBe(false);
  cleanup();

  const on = bar({ sidebarOpen: true, sidebarBusy: true, status: "Saving…", settingsAlert: true });
  const open = on.container.querySelector('button[aria-label="Close panel"]');
  expect(open?.getAttribute("aria-pressed")).toBe("true");
  expect(classes(open).has("bg-background")).toBe(true);
  expect(classes(open).has("text-foreground")).toBe(true);
  expect(open?.querySelector(".bg-accent-line")).not.toBeNull();
  expect(on.container.querySelector('button[aria-label^="More"] .bg-status-warning')).not.toBeNull();
  expect(on.container.textContent).toContain("Saving…");
});

test("the shared strings survive cn() with their ink", () => {
  // tailwind-merge reads text-<token> sizes as colours, so a size in the
  // control string would cost it text-muted-foreground.
  expect(cn(BAR_CONTROL).split(" ")).toContain("text-muted-foreground");
  expect(BAR_CONTROL).not.toMatch(/\btext-(meta|ui|caption|body)\b/);
  const merged = cn(BAR_CONTROL, BAR_CONTROL_ON).split(" ");
  expect(merged).toContain("text-foreground");
  expect(merged).not.toContain("text-muted-foreground");
  // The capsules and the phone's page chip are frosted the same way; the chip
  // sits over body text, so its fill is the near-opaque paper, not the glass.
  for (const s of [BAR_GROUP, GLASS_CHIP]) {
    expect(s).toContain("border-glass-border");
    expect(s).toMatch(/\bbackdrop-blur-/);
  }
  expect(BAR_GROUP).toContain("bg-glass");
  expect(GLASS_CHIP).toContain("bg-background/95");
});
