// A hold bar torn down while a native call is starting or up must not send
// `release_microphone` (docs/pitfall/1019). Plugin builds before the fix hang
// up a live call on that command, and every surface below tears a held bar
// down under a call:
//
// - the phone door chat and the phone call screen drop the bar the moment the
//   call goes live (composerVoiceDuringCall), so the release lands right behind
//   `start_conversation`;
// - the iPad reading conversation, the meals conversation and the phone lessons
//   keep the bar through a call (start_dictation is refused then), and leaving
//   one of them mid-call unmounts it, as does closing the iPad door chat, whose
//   `callLive` is phone-only (LumenTop.tsx).
//
// The call is started through the real bridge class (soul/voice/conversation.ts)
// on a fake transport, so what is checked is the signal the app raises, not one
// the test sets by hand. Run: bun test.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as core from "@tauri-apps/api/core";
import * as os from "@tauri-apps/plugin-os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { resetNativeCall } from "../../../../src/ai/voice/call-signal";
import { createNativeConversation, type ConversationBridge } from "../../../../src/soul/voice/conversation";
import { useDom } from "../../../support/dom";

const RELEASE = "plugin:voice|release_microphone";
const BAR = "Hold to Talk";
const invoked: string[] = [];

beforeEach(() => {
  invoked.length = 0;
  resetNativeCall();
  spyOn(core, "invoke").mockImplementation((async (command: string) => {
    invoked.push(command);
    return null;
  }) as typeof core.invoke);
  spyOn(os, "platform").mockReturnValue("ios");
});

const { act, cleanup, fireEvent, render } = await useDom();
afterEach(() => {
  cleanup();
  resetNativeCall();
});

const { Composer } = await import("../../../../src/ui/components/chat/Composer");
const { default: CallView } = await import("../../../../src/ui/components/chat/call/CallView");
const { composerVoiceDuringCall } = await import("../../../../src/ui/components/chat/composer-voice");

// The plugin's call half, answering every command. Its own log, apart from the
// composer's: only the composer's release is under test.
function nativeCall() {
  const bridge: ConversationBridge = {
    invoke: async <T,>() => undefined as T,
    subscribe: async () => ({ async unregister() {} }),
  };
  return createNativeConversation({}, bridge);
}

async function hold(container: HTMLElement) {
  const bar = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(BAR))!;
  await act(async () => {
    fireEvent.pointerDown(bar, { pointerId: 1 });
  });
}

function doorComposer(live: boolean) {
  // As DoorChat and LumenCallScreen pass it.
  return createElement(Composer, { onSend: () => {}, placeholder: "Ask…", pill: true, voice: composerVoiceDuringCall(live) });
}

test("the phone door: a call going live drops a held bar without releasing", async () => {
  const { container, rerender } = render(doorComposer(false));
  await hold(container);
  const call = nativeCall();
  await call.start(() => {});

  rerender(doorComposer(true));
  expect(container.textContent).not.toContain(BAR);
  expect(invoked).not.toContain(RELEASE);

  // Hung up through the call's own stop; the bar that comes back was never held.
  await call.stop();
  rerender(doorComposer(false));
  expect(container.textContent).toContain(BAR);
  expect(invoked).not.toContain(RELEASE);
});

test("the phone door: the bar dropped on a call still starting does not release either", async () => {
  const { container, rerender } = render(doorComposer(false));
  await hold(container);
  let answer: () => void = () => {};
  const bridge: ConversationBridge = {
    invoke: (command) =>
      command === "plugin:voice|start_conversation" ? new Promise((r) => (answer = () => r(undefined as never))) : Promise.resolve(undefined as never),
    subscribe: async () => ({ async unregister() {} }),
  };
  const call = createNativeConversation({}, bridge);
  const starting = call.start(() => {});

  rerender(doorComposer(true));
  expect(invoked).not.toContain(RELEASE);
  // The start is only sent once the subscribe has resolved.
  await new Promise((r) => setTimeout(r, 0));
  answer();
  await starting;
  await call.stop();
});

test("the same bar dropped with no call held still lets the microphone go", async () => {
  // What the path does with nothing to protect: the release is real, which is
  // why it hangs up a call on a plugin that ends one on it.
  const { container, rerender } = render(doorComposer(false));
  await hold(container);
  rerender(doorComposer(true));
  expect(invoked).toContain(RELEASE);
});

test.each([
  ["the iPad reading conversation", { voice: { glossary: "Frankenstein" }, hostBar: true, stickKey: "t1" }],
  ["the meals conversation", { voice: { glossary: "Frankenstein" }, scalable: false, stickKey: "meals" }],
  ["a phone lesson", { stickKey: "lesson" }],
])("%s: leaving it mid-call does not release a held bar", async (_name, props) => {
  const view = () => createElement(CallView, { messages: [], onSend: () => {}, onHangUp: () => {}, ...props });
  const { container, unmount } = render(view());
  await hold(container);
  const call = nativeCall();
  await call.start(() => {});

  unmount();
  expect(invoked).not.toContain(RELEASE);
  await call.stop();

  // After the hang-up the next held bar lets go as before.
  const later = render(view());
  await hold(later.container);
  later.unmount();
  expect(invoked).toContain(RELEASE);
});

test("the surfaces that drop the bar on a call do it through composerVoiceDuringCall", () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), "../../../../src/ui/components/companion");
  expect(readFileSync(join(src, "DoorChat.tsx"), "utf8")).toContain("voice={composerVoiceDuringCall(callLive)}");
  expect(readFileSync(join(src, "LumenCallScreen.tsx"), "utf8")).toContain("voice={composerVoiceDuringCall(live)}");
  // Only the phone's door drops it; the iPad's keeps it through the call.
  expect(readFileSync(join(src, "LumenTop.tsx"), "utf8")).toContain("callLive={asPhone && live}");
});
