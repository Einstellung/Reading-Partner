// The iOS composer's switch into on-device dictation, on every surface that
// carried it in 0.29.2, rendered as each shell mounts it (src/App.tsx,
// src/ui/components/meals/MealsCall.tsx, rehearsal/CoachView.tsx,
// retell/RetellView.tsx). The lessons opted out long before (docs/74) and the
// door's composer is covered in companion/lumen-composer.test.ts.
//
// Run: bun test.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as os from "@tauri-apps/plugin-os";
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

function hasSwitch(root: HTMLElement): boolean {
  return root.querySelector(`button[aria-label="${t("chat.composer.switchToVoice")}"]`) !== null;
}

function callView(props: Partial<Parameters<typeof CallView>[0]>): HTMLElement {
  return render(createElement(CallView, { messages: [], onSend: () => {}, onHangUp: () => {}, ...props })).container;
}

test.each([
  ["empty", [] as ThreadMessage[]],
  ["with replies", rows],
])("the iPad reading conversation (%s) offers dictation", (_name, messages) => {
  // As App.tsx mounts the chat-main view, for a book thread and a mark thread alike.
  expect(hasSwitch(callView({ messages, voice: glossary, hostBar: true, stickKey: "t1" }))).toBe(true);
});

test("the meals conversation offers dictation", () => {
  // As MealsCall mounts it.
  expect(hasSwitch(callView({ messages: rows, voice: glossary, scalable: false, stickKey: "meals" }))).toBe(true);
});

test("the margin bubble offers dictation", () => {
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

test("the rehearsal coach and retell composers offer dictation", () => {
  const { container } = render(createElement(Composer, { onSend: () => {}, placeholder: "Say it back…", pill: true }));
  expect(hasSwitch(container)).toBe(true);
});

test("a surface that opts out, and a voice bar standing in for the composer, show none", () => {
  expect(hasSwitch(callView({ messages: rows, voice: false }))).toBe(false);
  expect(hasSwitch(callView({ messages: rows, voice: glossary, replaceComposer: createElement("div") }))).toBe(false);
});
