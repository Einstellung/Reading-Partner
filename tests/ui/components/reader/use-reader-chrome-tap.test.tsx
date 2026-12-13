// DOM-level regressions for iPad middle-tap toggling in useReaderChrome:
// - a leaked pointerdown (touch, pen, or mouse) never wedges future taps
// - a genuine two-finger gesture still cancels the tap, even when finger 1 lifts first
// - a dropped two-finger system gesture recovers on the very next single-finger tap
// - a child calling stopPropagation() on pointerup cannot swallow the tap
// - a synthetic pointerup emitted by the touch router does not trigger a tap
// - moving past tap slop and returning before pointerup does not trigger a tap
// - a stale DOM selection outside the reader pane does not block middle tap
import { afterEach, expect, test } from "bun:test";
import { useRef } from "react";
import { useDom } from "../../../support/dom";

const { cleanup, render, act } = await useDom();
const { SYNTHETIC_ENGINE_POINTER_UP } = await import(
  "../../../../src/reading/engine/gesture/attach-touch"
);
const { TAP_SLOP_PX, useReaderChrome } = await import(
  "../../../../src/ui/components/reader/use-reader-chrome"
);

afterEach(cleanup);

function Harness({ onChildPointerUp }: { onChildPointerUp?: (e: PointerEvent) => void }) {
  const paneRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const chrome = useReaderChrome(paneRef, barRef, true, { toolType: "none" });
  return (
    <div>
      <header ref={barRef} data-shown={String(chrome.shown)} />
      <div
        ref={(el) => {
          (paneRef as { current: HTMLDivElement | null }).current = el;
          if (el) {
            el.getBoundingClientRect = () =>
              ({
                left: 0,
                top: 0,
                right: 1000,
                bottom: 800,
                width: 1000,
                height: 800,
                x: 0,
                y: 0,
                toJSON() {},
              }) as DOMRect;
          }
        }}
        data-testid="pane"
      >
        <div
          data-testid="scroller"
          ref={(el) => {
            if (!el || !onChildPointerUp) return;
            el.addEventListener("pointerup", onChildPointerUp, { capture: true });
          }}
        />
      </div>
      <div data-testid="outside">outside text</div>
    </div>
  );
}

function pointer(
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  init: {
    id: number;
    x?: number;
    y?: number;
    pointerType?: string;
    isPrimary?: boolean;
    syntheticEngineUp?: boolean;
  },
) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: init.id,
    pointerType: init.pointerType ?? "touch",
    isPrimary: init.isPrimary ?? true,
    clientX: init.x ?? 500,
    clientY: init.y ?? 400,
  });
  if (init.syntheticEngineUp) {
    (ev as unknown as Record<symbol, boolean>)[SYNTHETIC_ENGINE_POINTER_UP] = true;
  }
  return ev;
}

function touchEvent(type: "touchstart" | "touchend" | "touchcancel", count: number) {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "touches", {
    value: Array.from({ length: count }, (_, identifier) => ({ identifier })),
  });
  return ev;
}

async function flushTap() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
}

test("a leaked primary touch pointerdown without pointerup does not wedge subsequent middle taps", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");
  expect(header.getAttribute("data-shown")).toBe("true");

  scroller.dispatchEvent(pointer("pointerdown", { id: 1 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 1 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");

  // Simulated iPadOS interrupted touch: pointerdown arrives, pointerup/cancel never arrives.
  scroller.dispatchEvent(pointer("pointerdown", { id: 2 }));

  // Next single-finger primary tap must self-heal and bring the bar back.
  scroller.dispatchEvent(pointer("pointerdown", { id: 3, isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 3, isPrimary: true }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");
});

test("leaked pen, mouse, and touch pointerdowns do not wedge taps across pointer types", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  // Leaked pen pointerdown must not wedge a subsequent finger tap.
  scroller.dispatchEvent(pointer("pointerdown", { id: 10, pointerType: "pen", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerdown", { id: 11, pointerType: "touch", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 11, pointerType: "touch", isPrimary: true }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");

  // Leaked mouse pointerdown must not wedge a subsequent finger tap.
  scroller.dispatchEvent(pointer("pointerdown", { id: 12, pointerType: "mouse", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerdown", { id: 13, pointerType: "touch", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 13, pointerType: "touch", isPrimary: true }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");

  // Leaked touch pointerdown must not wedge a subsequent Apple Pencil tap.
  scroller.dispatchEvent(pointer("pointerdown", { id: 14, pointerType: "touch", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerdown", { id: 15, pointerType: "pen", isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 15, pointerType: "pen", isPrimary: true }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");
});

test("a genuine two-finger gesture suppresses middle tap even if finger 1 lifts before finger 3 lands", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  scroller.dispatchEvent(pointer("pointerdown", { id: 20, isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerdown", { id: 21, isPrimary: false }));
  scroller.dispatchEvent(pointer("pointerup", { id: 20, isPrimary: true }));
  // Finger 2 is still down when finger 3 lands as primary.
  scroller.dispatchEvent(pointer("pointerdown", { id: 22, isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 22, isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerup", { id: 21, isPrimary: false }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");
});

test("a dropped two-finger system gesture recovers on the very next single-finger tap", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  // Two-finger gesture whose pointercancel and touchcancel are both dropped.
  scroller.dispatchEvent(pointer("pointerdown", { id: 30, isPrimary: true }));
  scroller.dispatchEvent(pointer("pointerdown", { id: 31, isPrimary: false }));

  // Next single-finger tap delivers pointerdown + touchstart(touches=1) + pointerup.
  scroller.dispatchEvent(pointer("pointerdown", { id: 32, isPrimary: true }));
  window.dispatchEvent(touchEvent("touchstart", 1));
  scroller.dispatchEvent(pointer("pointerup", { id: 32, isPrimary: true }));
  window.dispatchEvent(touchEvent("touchend", 0));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");
});

test("a child stopping propagation on pointerup does not block middle tap", async () => {
  const { container, getByTestId } = render(
    <Harness onChildPointerUp={(e) => e.stopPropagation()} />,
  );
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  scroller.dispatchEvent(pointer("pointerdown", { id: 40 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 40 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");

  scroller.dispatchEvent(pointer("pointerdown", { id: 41 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 41 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");
});

test("a synthetic pointerup emitted by attach-touch does not trigger middle tap", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  scroller.dispatchEvent(pointer("pointerdown", { id: 50 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 50, syntheticEngineUp: true }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");

  // The real finger lift after a drag past slop does not toggle either.
  scroller.dispatchEvent(pointer("pointermove", { id: 50, x: 500 + TAP_SLOP_PX + 20 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 50, x: 500 + TAP_SLOP_PX + 20 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");
});

test("moving past tap slop and returning to the starting coordinates does not trigger middle tap", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");

  scroller.dispatchEvent(pointer("pointerdown", { id: 60, x: 500, y: 400 }));
  scroller.dispatchEvent(pointer("pointermove", { id: 60, x: 500 + TAP_SLOP_PX + 5, y: 400 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 60, x: 500, y: 400 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("true");
});

test("a stale DOM selection outside the reader pane does not block middle tap", async () => {
  const { container, getByTestId } = render(<Harness />);
  const header = container.querySelector("header")!;
  const scroller = getByTestId("scroller");
  const outside = getByTestId("outside");

  const range = document.createRange();
  range.selectNodeContents(outside);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  expect(window.getSelection()?.isCollapsed).toBe(false);

  scroller.dispatchEvent(pointer("pointerdown", { id: 70 }));
  scroller.dispatchEvent(pointer("pointerup", { id: 70 }));
  await flushTap();
  expect(header.getAttribute("data-shown")).toBe("false");

  sel?.removeAllRanges();
});
