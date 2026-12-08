// Who keeps the call's composer above the keyboard (src/ui/components/chat/
// CallView.tsx). On its own the call pads itself by what the keyboard covers;
// inside a shell that moves itself above the keyboard (the phone's) it must not,
// or the keyboard is counted twice. The viewport is the iPad after an app
// switch, the one reading where the padding is not 0 (docs/pitfall/392).
// A phone on its side with the software keyboard up has too little left for the
// call's top bar, and the shell says so: the call drops it.
//
// Run: bun test.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { createElement, createRef } from "react";
import { useDom } from "../../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();
const { default: CallView } = await import("../../../../../src/ui/components/chat/call/CallView");
const { ShellKeyboardContext } = await import("../../../../../src/ui/components/common/useKeyboardInset");

const saved = { vv: Object.getOwnPropertyDescriptor(window, "visualViewport"), inner: window.innerHeight };

beforeEach(() => {
  const vv = Object.assign(new EventTarget(), { height: 963, width: 1024, offsetTop: 0, offsetLeft: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 1366 });
});

afterEach(() => {
  cleanup();
  if (saved.vv) Object.defineProperty(window, "visualViewport", saved.vv);
  else delete (window as { visualViewport?: unknown }).visualViewport;
  Object.defineProperty(window, "innerHeight", { configurable: true, value: saved.inner });
});

const message = { id: "m1", role: "assistant" as const, content: "Hello." };

type Shell = { covered: number; cramped: boolean } | null;

function draw(shellKeyboard: Shell, props: Record<string, unknown> = { header: createElement("div", { "data-bar": "" }, "bar") }): HTMLElement {
  const call = createElement(CallView, {
    messages: [message] as never,
    onSend: () => {},
    onHangUp: () => {},
    ...props,
  });
  const { container } = render(createElement(ShellKeyboardContext.Provider, { value: shellKeyboard }, call));
  return container.firstElementChild as HTMLElement;
}

const composerRow = (root: HTMLElement) => root.querySelector("textarea")!.closest(".px-4") as HTMLElement;

test("on its own the call pads itself by the covered height", () => {
  const root = draw(null);
  expect(root.style.paddingBottom).toBe("403px");
  expect(composerRow(root).className).toContain("pb-after-safe-6");
});

test("in a shell that moves itself, the call pads by what the shell says is covered", () => {
  const root = draw({ covered: 413, cramped: false });
  // The padding is coveredPadding(413), a calc over env() this DOM does not
  // parse; what can be read here is that the call did not measure for itself.
  expect(root.style.paddingBottom).not.toBe("403px");
  expect(composerRow(root).className).toContain("pb-2");
});

test("in that shell with the keyboard down the call does not measure for itself", () => {
  // The viewport still reads as the iPad's shrunk one: the shell's word wins.
  const root = draw({ covered: 0, cramped: false });
  expect(root.style.paddingBottom).toBe("");
  expect(composerRow(root).className).toContain("pb-after-safe-6");
});

const list = (root: HTMLElement) => root.querySelector(".overflow-y-auto") as HTMLElement;
const focus = { chapter: "Chapter 3", firstPage: 40, lastPage: 52, onClear: () => {} };

test("with room for it the call keeps the host's bar", () => {
  const root = draw({ covered: 413, cramped: false });
  expect(root.querySelector("[data-bar]")).not.toBeNull();
});

test("cramped, the call drops the host's bar for the composer and the conversation", () => {
  const root = draw({ covered: 272, cramped: true });
  expect(root.querySelector("[data-bar]")).toBeNull();
  expect(root.querySelector("textarea")).not.toBeNull();
  expect(list(root).className).toContain("pt-4");
});

test("cramped, a call without a bar drops its corner controls, its chapter line and the room kept under them", () => {
  const roomy = draw({ covered: 0, cramped: false }, { chapterFocus: focus });
  expect(roomy.querySelector('[aria-label="Close"]')).not.toBeNull();
  expect(roomy.textContent).toContain("Chapter 3");
  // The room is the top band above the transcript, not padding inside it.
  expect(roomy.querySelector("[data-call-header]")).not.toBeNull();
  expect(list(roomy).className).toContain("pt-2");
  cleanup();

  const root = draw({ covered: 272, cramped: true }, { chapterFocus: focus });
  expect(root.querySelector('[aria-label="Close"]')).toBeNull();
  expect(root.textContent).not.toContain("Chapter 3");
  expect(list(root).className).toContain("pt-4");
  expect(root.querySelector("[data-call-header]")).toBeNull();
  expect(root.querySelector("textarea")).not.toBeNull();
});

test("the supplied focus opens this composer and the first card keeps its draft", () => {
  const focusComposerRef = createRef<() => void>();
  const onSend = () => { throw new Error("focusing or revealing a card sent a message"); };
  const props = { onSend, onHangUp: () => {}, focusComposerRef };
  const { container, rerender } = render(createElement(CallView, { ...props, messages: [] }));
  const field = container.querySelector("textarea")!;
  focusComposerRef.current?.();
  expect(document.activeElement === field).toBe(true);
  fireEvent.change(field, { target: { value: "My draft" } });
  rerender(createElement(CallView, {
    ...props,
    messages: [{ role: "ai", ts: 1, text: "First row" }],
    revealLatest: {},
  }));
  expect(container.querySelector("textarea") === field).toBe(true);
  expect(field.value).toBe("My draft");
});
