// Voice first on iOS (docs/15): every composer surface opens on the hold-to-talk
// bar with a switch to the keyboard, rendered as each shell mounts it
// (src/App.tsx, meals/MealsCall.tsx, rehearsal/CoachView.tsx,
// retell/RetellView.tsx, phone/lesson/PhoneLesson.tsx, PhoneBookLesson.tsx).
// The door's composer is covered in companion/lumen-composer.test.ts. The one
// opt-out left is a live native call holding the microphone.
//
// Run: bun test.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { t } from "../../../../src/i18n";
import type { ThreadMessage } from "../../../../src/ui/components/chat/types";
import { useDom } from "../../../support/dom";

const { cleanup, render } = await useDom();
const { default: CallView } = await import("../../../../src/ui/components/chat/call/CallView");
const { default: CallBubble } = await import("../../../../src/ui/components/chat/call/CallBubble");
const { Composer } = await import("../../../../src/ui/components/chat/Composer");

beforeEach(() => {
  spyOn(os, "platform").mockReturnValue("ios");
});
afterEach(cleanup);

const glossary = { glossary: "Frankenstein" };
const rows: ThreadMessage[] = [
  { role: "user", text: "Why does he run?", ts: 1 },
  { role: "ai", text: "Because the creature is real.", ts: 2 },
];

// Opens on the bar, with the keyboard one tap away.
function hasSwitch(root: HTMLElement): boolean {
  return (
    root.querySelector(`button[aria-label="${t("chat.composer.switchToKeyboard")}"]`) !== null &&
    (root.textContent ?? "").includes("Hold to Talk") &&
    root.querySelector("textarea") === null
  );
}

function callView(props: Partial<Parameters<typeof CallView>[0]>): HTMLElement {
  return render(createElement(CallView, { messages: [], onSend: () => {}, onHangUp: () => {}, ...props })).container;
}

test.each([
  ["empty", [] as ThreadMessage[]],
  ["with replies", rows],
])("the iPad reading conversation (%s) opens on dictation", (_name, messages) => {
  // As App.tsx mounts the chat-main view, for a book thread and a mark thread alike.
  expect(hasSwitch(callView({ messages, voice: glossary, hostBar: true, stickKey: "t1" }))).toBe(true);
});

test("the meals conversation opens on dictation", () => {
  // As MealsCall mounts it.
  expect(hasSwitch(callView({ messages: rows, voice: glossary, scalable: false, stickKey: "meals" }))).toBe(true);
});

test("the margin bubble opens on dictation", () => {
  const { container } = render(
    createElement(CallBubble, {
      anchor: { x: 200, y: 200 },
      messages: rows,
      onSend: () => {},
      onExpand: () => {},
      onClose: () => {},
      voice: glossary,
    }),
  );
  expect(hasSwitch(container)).toBe(true);
});

test("the rehearsal coach and retell composers open on dictation", () => {
  const { container } = render(createElement(Composer, { onSend: () => {}, placeholder: "Say it back…", pill: true }));
  expect(hasSwitch(container)).toBe(true);
});

test("the phone lessons open on dictation", () => {
  // As PhoneLesson and PhoneBookLesson mount it: no voice prop, no scaling.
  expect(hasSwitch(callView({ messages: rows, stickKey: "lesson" }))).toBe(true);
  expect(hasSwitch(callView({ messages: [], scalable: false, emptyTitle: "Frankenstein", streaming: true, onStop: () => {} }))).toBe(true);
});

test("no surface opts out of the composer's voice in the source", () => {
  // composerVoiceDuringCall is the only way a caller turns it off.
  const src = join(dirname(fileURLToPath(import.meta.url)), "../../../../src");
  for (const file of ["ui/components/phone/lesson/PhoneLesson.tsx", "ui/components/phone/lesson/PhoneBookLesson.tsx", "App.tsx", "ui/components/meals/MealsCall.tsx", "ui/components/rehearsal/CoachView.tsx", "ui/components/retell/RetellView.tsx"]) {
    expect(readFileSync(join(src, file), "utf8")).not.toContain("voice={false}");
  }
});

test("a surface that opts out, and a voice bar standing in for the composer, show none", () => {
  expect(hasSwitch(callView({ messages: rows, voice: false }))).toBe(false);
  expect(hasSwitch(callView({ messages: rows, voice: glossary, replaceComposer: createElement("div") }))).toBe(false);
});
