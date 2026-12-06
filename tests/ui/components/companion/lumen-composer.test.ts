import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { createElement } from "react";
import { t } from "../../../../src/i18n";
import { appendMessage, flushThreads, rebuildThreadStoreForTests } from "../../../../src/platform/app/threads";
import { doorDate, doorKey, openDoorThread } from "../../../../src/soul/door";
import { requestCall } from "../../../../src/soul/voice/live/call-host";
import type { VoiceCall } from "../../../../src/soul/voice/voice-call";
import { installAppData } from "../../../support/appdata-fake";
import { useDom } from "../../../support/dom";

const { act, cleanup, fireEvent, render } = await useDom();
const { LumenTop } = await import("../../../../src/ui/components/companion/LumenTop");

const ignore = () => {};
const voice: VoiceCall = {
  start: async () => {},
  stop: async () => {},
  subscribePhase: (callback) => {
    callback("listening");
    return ignore;
  },
  subscribeLevel: () => ignore,
  subscribeEnvelope: () => ignore,
  subscribeError: () => ignore,
  subscribeActivity: () => ignore,
  snapshot: () => { throw new Error("No voice snapshot in this test"); },
  settled: async () => {},
};

beforeEach(async () => {
  installAppData();
  rebuildThreadStoreForTests();
  const date = doorDate();
  const thread = await openDoorThread(date);
  appendMessage(doorKey(date), thread.id, { role: "ai", text: "The door's history", ts: Date.now() });
  await flushThreads();
});

afterEach(cleanup);

function screen(shell: "phone" | "desktop", platform: "ios" | "macos") {
  spyOn(os, "platform").mockReturnValue(platform);
  const view = render(createElement(LumenTop, { shell, shown: true }));
  const key = (name: string) => view.container.querySelector<HTMLButtonElement>(`[data-lumen="${name}"]`)!;
  const dialog = () => view.getByRole("dialog");
  const field = () => dialog().querySelector<HTMLTextAreaElement>("textarea")!;
  const mic = () => dialog().querySelector<HTMLButtonElement>(`button[aria-label="${t("chat.composer.switchToVoice")}"]`);
  const keyboardSwitch = () => dialog().querySelector<HTMLButtonElement>(`button[aria-label="${t("chat.composer.switchToKeyboard")}"]`);
  // Voice first (docs/15): the hold bar, the switch to the keyboard, no field.
  const onVoice = () => Boolean(keyboardSwitch()) && (dialog().textContent ?? "").includes("Hold to Talk") && !dialog().querySelector("textarea");
  // The composer's row, in either mode: the field's parent or the switch's.
  const row = () => (dialog().querySelector("textarea") ?? keyboardSwitch())!.parentElement!;
  const tapLumen = async () => {
    await act(async () => fireEvent.click(key("head")));
    expect(dialog().textContent).toContain("The door's history");
  };
  const start = async () => {
    await act(async () => { expect(requestCall(async () => voice)).toBe(true); });
  };
  const toggleVoice = () => {
    fireEvent.click(mic()!);
    const keyboard = dialog().querySelector<HTMLButtonElement>(`button[aria-label="${t("chat.composer.switchToKeyboard")}"]`)!;
    expect(Boolean(keyboard)).toBe(true);
    fireEvent.click(keyboard);
    expect(Boolean(field())).toBe(true);
  };
  return { ...view, key, dialog, field, mic, keyboardSwitch, onVoice, row, tapLumen, start, toggleVoice };
}

test("the phone call circle opens the normal door composer and keeps it after hang-up", async () => {
  const ui = screen("phone", "ios");
  await ui.tapLumen();
  expect(ui.onVoice()).toBe(true);
  fireEvent.click(ui.keyboardSwitch()!);
  const baseline = ui.field().parentElement?.outerHTML;
  expect(Boolean(ui.mic())).toBe(true);
  fireEvent.click(ui.key("close"));

  await ui.start();
  await ui.tapLumen();
  const door = ui.dialog();
  const field = ui.field();
  expect(document.activeElement === field).toBe(true);
  expect(Boolean(ui.mic())).toBe(false);
  expect(Boolean(ui.keyboardSwitch())).toBe(false);
  fireEvent.click(ui.key("end"));

  // The field was focused during the call, so the keyboard stays the choice.
  expect(ui.dialog() === door).toBe(true);
  expect(ui.field() === field).toBe(true);
  expect(ui.field().parentElement?.outerHTML).toBe(baseline);
  ui.toggleVoice();
});

test("a door already open on the phone keeps its draft and gets dictation back", async () => {
  const ui = screen("phone", "ios");
  await ui.tapLumen();
  expect(ui.onVoice()).toBe(true);
  fireEvent.click(ui.keyboardSwitch()!);
  fireEvent.change(ui.field(), { target: { value: "A draft" } });
  fireEvent.click(ui.mic()!);

  await ui.start();
  expect(ui.field().value).toBe("A draft");
  expect(Boolean(ui.mic())).toBe(false);
  expect(Boolean(ui.dialog().querySelector(`button[aria-label="${t("chat.composer.send")}"]`))).toBe(true);
  fireEvent.click(ui.key("end"));

  expect(ui.onVoice()).toBe(true);
  fireEvent.click(ui.keyboardSwitch()!);
  expect(ui.field().value).toBe("A draft");
  ui.toggleVoice();
});

test.each(["ios", "macos"] as const)("wide full call returns to the door composer on %s", async (platform) => {
  const ui = screen("desktop", platform);
  await ui.tapLumen();
  const canDictate = platform === "ios";
  expect(ui.onVoice()).toBe(canDictate);
  const baseline = ui.row().outerHTML;
  fireEvent.click(ui.key("close"));

  await ui.start();
  await ui.tapLumen();
  fireEvent.click(ui.key("expand"));
  expect(Boolean(ui.container.querySelector('[data-lumen-call="full"]'))).toBe(true);
  const row = ui.row();
  fireEvent.click(ui.key("end"));

  expect(Boolean(ui.container.querySelector('[data-lumen-call="full"]'))).toBe(false);
  expect(ui.row() === row).toBe(true);
  expect(ui.row().outerHTML).toBe(baseline);
  expect(ui.onVoice()).toBe(canDictate);
  if (canDictate) {
    fireEvent.click(ui.keyboardSwitch()!);
    ui.toggleVoice();
  }
});
