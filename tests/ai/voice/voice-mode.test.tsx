// The composer's voice mode (src/ui/components/chat/Composer.tsx, HoldToTalk.tsx):
// that a host that dictates on device opens every composer on the hold bar
// (docs/15), that the switch swaps it for the field and the choice lasts until
// unmount, and that the desktop and Android composers are untouched. The
// gesture itself is ai/voice/hold-machine.ts and is tested there; what is
// checked here is what is on screen and what reaches the plugin.
//
// The platform is mocked because it is the whole gate: hasOnDeviceDictation()
// asks the OS plugin, and under bun there is none. Run: bun test.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as core from "@tauri-apps/api/core";
import * as os from "@tauri-apps/plugin-os";
import { createRef } from "react";
import { useDom } from "../../support/dom";
import { resetNativeCall } from "../../../src/ai/voice/call-signal";
import { loadVoiceCapability, resetVoiceCapability } from "../../../src/platform/app/voice-capability";

// Every invoke the composer makes, recorded. The one this file is here for is
// the release the hold bar sends as it goes away: the native side keeps the
// microphone standing between holds and the orange indicator with it, and
// leaving voice mode is the only thing that puts either out.
const invoked: string[] = [];

// The host, mutable so one file can be several of them. Read through the spy
// at call time, so a test sets it before it renders.
let host: os.Platform = "ios";

// Spies rather than mock.module: mock.module rewrites the registry for every
// file that runs after this one and does not roll back (docs/pitfall/119),
// which is how this file used to leave every later file on a host of its
// choosing. The preload restores a spy between cases, so both go up in
// beforeEach (docs/pitfall/171).
beforeEach(() => {
  invoked.length = 0;
  host = "ios";
  resetNativeCall();
  resetVoiceCapability();
  spyOn(core, "invoke").mockImplementation((async (command: string) => {
    invoked.push(command);
    return null;
  }) as typeof core.invoke);
  spyOn(os, "platform").mockImplementation(() => host);
});

const { act, cleanup, fireEvent, render } = await useDom();
afterEach(() => {
  resetVoiceCapability();
  cleanup();
});

// After the window is up, not statically: the composer reaches react-dom, which
// decides once at evaluation whether it is in a browser (tests/support/dom.ts).
const { Composer } = await import("../../../src/ui/components/chat/Composer");
const { opensInVoice, resolveComposerVoice } = await import("../../../src/ui/components/chat/composer-voice");

const TO_VOICE = "Switch to voice";
const TO_KEYBOARD = "Switch to keyboard";
const BAR = "Hold to Talk";
const RELEASE = "plugin:voice|release_microphone";

test("resolveComposerVoice: on by default where the host dictates", () => {
  expect(resolveComposerVoice(undefined, true)).toEqual({ glossary: "" });
  expect(resolveComposerVoice({ glossary: "CD-LAM" }, true)).toEqual({ glossary: "CD-LAM" });
});

test("resolveComposerVoice: voice={false} opts a surface out of both voice paths", () => {
  expect(resolveComposerVoice(false, true)).toBeNull();
});

test("resolveComposerVoice: a host that cannot dictate never sees the switch", () => {
  expect(resolveComposerVoice(undefined, false)).toBeNull();
});

test("opensInVoice: voice unless there is already something to send", () => {
  expect(opensInVoice({ text: "", images: 0 })).toBe(true);
  expect(opensInVoice({ text: "  \n", images: 0 })).toBe(true);
  expect(opensInVoice({ text: "A draft", images: 0 })).toBe(false);
  expect(opensInVoice({ text: "", images: 1 })).toBe(false);
});

test("a dictating host opens on the hold bar, with the switch to the keyboard", () => {
  const { container, getByLabelText } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(getByLabelText(TO_KEYBOARD)).toBeTruthy();
  expect(container.textContent).toContain(BAR);
  expect(container.querySelector("textarea")).toBeNull();
  // The send button goes with the field: in voice mode a release is the send.
  expect(container.querySelector('[aria-label="Send"]')).toBeNull();
});

test("the bordered and the conversation composers open on the hold bar too", () => {
  for (const props of [{}, { pill: true, conversation: true }]) {
    const { container, getByLabelText, unmount } = render(<Composer onSend={() => {}} placeholder="Ask…" {...props} />);
    expect(getByLabelText(TO_KEYBOARD)).toBeTruthy();
    expect(container.textContent).toContain(BAR);
    unmount();
  }
});

test("switching to the keyboard swaps the bar for the field, and back again", () => {
  const { container, getByLabelText } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);

  fireEvent.click(getByLabelText(TO_KEYBOARD));
  expect(container.querySelector("textarea")).toBeTruthy();
  expect(container.textContent).not.toContain(BAR);

  fireEvent.click(getByLabelText(TO_VOICE));
  expect(container.textContent).toContain(BAR);
  expect(container.querySelector("textarea")).toBeNull();
});

test("the keyboard lasts until the composer unmounts, and the next one opens on voice", () => {
  const first = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  fireEvent.click(first.getByLabelText(TO_KEYBOARD));
  fireEvent.change(first.container.querySelector("textarea")!, { target: { value: "A draft" } });
  // A re-render with new props is the same composer: it stays on the keyboard.
  first.rerender(<Composer onSend={() => {}} placeholder="Ask…" pill streaming />);
  expect(first.container.querySelector("textarea")?.value).toBe("A draft");
  first.unmount();

  const second = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(second.container.textContent).toContain(BAR);
});

test("a staged image puts the composer on the keyboard, where Send is", () => {
  const image = { id: "i1", status: "ready" as const, mediaType: "image/png" as const, data: "AA==" };
  const opened = render(<Composer onSend={() => {}} placeholder="Ask…" pill pendingImages={[image]} />);
  expect(opened.container.querySelector("textarea")).toBeTruthy();
  expect(opened.container.querySelector('[aria-label="Send"]')).toBeTruthy();
  opened.unmount();

  const later = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(later.container.textContent).toContain(BAR);
  later.rerender(<Composer onSend={() => {}} placeholder="Ask…" pill pendingImages={[image]} />);
  expect(later.container.querySelector("textarea")).toBeTruthy();
});

test("focusing the composer from outside puts it on the keyboard", () => {
  const focus = createRef<() => void>();
  const { container } = render(<Composer onSend={() => {}} placeholder="Ask…" pill focusRef={focus} />);
  expect(container.textContent).toContain(BAR);
  act(() => focus.current?.());
  const field = container.querySelector("textarea");
  expect(field).toBeTruthy();
  expect(document.activeElement === field).toBe(true);
});

test("Send and Stop stay on the voice row while a reply streams", () => {
  for (const props of [{}, { pill: true }, { pill: true, conversation: true }]) {
    const { container, unmount } = render(
      <Composer onSend={() => {}} placeholder="Ask…" streaming onStop={() => {}} {...props} />,
    );
    expect(container.textContent).toContain(BAR);
    expect(container.querySelector('[aria-label="Stop"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Send"]')).toBeTruthy();
    unmount();
  }
});

test("desktop and Android composers have no switch and no bar", async () => {
  for (const other of ["linux", "macos", "windows", "android"] as const) {
    host = other;
    const { container, unmount } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
    expect(container.querySelector(`[aria-label="${TO_VOICE}"]`)).toBeNull();
    expect(container.querySelector(`[aria-label="${TO_KEYBOARD}"]`)).toBeNull();
    expect(container.textContent).not.toContain(BAR);
    expect(container.querySelector("textarea")).toBeTruthy();
    unmount();
  }

  host = "macos";
  await loadVoiceCapability((async () => ({ call: true })) as <T>() => Promise<T>);
  const { container, unmount } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(container.querySelector(`[aria-label="${TO_VOICE}"]`)).toBeNull();
  expect(container.querySelector(`[aria-label="${TO_KEYBOARD}"]`)).toBeNull();
  expect(container.textContent).not.toContain(BAR);
  expect(container.querySelector("textarea")).toBeTruthy();
  unmount();
});

// Every composer opens on the bar, so the bar showing must not touch the
// microphone. It is built by the first hold and not before it, because the
// indicator lights when the engine starts (docs/pitfall/167) and a warm-up would
// light it over a user who has not said anything yet.
test("opening on the bar asks the plugin for nothing", () => {
  const { container } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(container.textContent).toContain(BAR);
  expect(invoked.filter((c) => c.startsWith("plugin:voice|"))).toEqual([]);
});

function hold(container: HTMLElement) {
  const bar = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(BAR))!;
  fireEvent.pointerDown(bar, { pointerId: 1 });
}

// After a hold the native side keeps the session, the engine and the tap
// standing for the next one — which is what makes every press after the first
// 300 ms instead of a second — and the orange indicator is lit the whole time.
// Switching to the keyboard has to put it out immediately.
test("after a hold, switching to the keyboard lets the microphone go", async () => {
  const { container, getByLabelText } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  await act(async () => hold(container));
  expect(invoked).not.toContain(RELEASE);

  fireEvent.click(getByLabelText(TO_KEYBOARD));
  expect(invoked).toContain(RELEASE);
});

// Leaving the chat is the same event, and the bar has no other way of hearing
// about it: nothing tells it the screen went away, only that it is unmounted.
test("after a hold, the composer going away lets the microphone go", async () => {
  const { container, unmount } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  await act(async () => hold(container));
  expect(invoked).not.toContain(RELEASE);

  unmount();
  expect(invoked).toContain(RELEASE);
});

// A bar never held has nothing standing to release, and the release also stops
// a read-aloud (VoicePlugin.releaseMicrophone).
test("a bar that was never held releases nothing when it goes", () => {
  const { container, getByLabelText, rerender, unmount } = render(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  expect(container.textContent).toContain(BAR);
  rerender(<Composer onSend={() => {}} placeholder="Ask…" pill voice={false} />);
  expect(container.textContent).not.toContain(BAR);
  rerender(<Composer onSend={() => {}} placeholder="Ask…" pill />);
  fireEvent.click(getByLabelText(TO_KEYBOARD));
  unmount();
  expect(invoked).not.toContain(RELEASE);
});
