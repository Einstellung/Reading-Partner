import { afterEach, expect, spyOn, test } from "bun:test";
import { isVoiceCorrection, markVoiceCorrection } from "../../../../src/platform/app/voice-correction";
import { correctedGlyphs } from "../../../../src/ui/components/chat/correction-ink";
import type { ThreadMessage } from "../../../../src/ui/components/chat/types";
import { useDom } from "../../../support/dom";

const { act, cleanup, render } = await useDom();
const { MessageList } = await import("../../../../src/ui/components/chat/MessageList");
afterEach(cleanup);

const ink = "[data-voice-correction]";

function user(text: string, fields: Partial<ThreadMessage> = {}): ThreadMessage {
  return { role: "user", text, ts: 1, ...fields };
}

test("the marker matches the exact before and after and expires", () => {
  const clock = spyOn(Date, "now").mockReturnValue(100);
  try {
    markVoiceCorrection("an error", "an edit");
    markVoiceCorrection("same", "same");
    expect(isVoiceCorrection("an error", "an edit")).toBe(true);
    expect(isVoiceCorrection("an edit", "an error")).toBe(false);
    expect(isVoiceCorrection("same", "same")).toBe(false);
    clock.mockReturnValue(1_100);
    expect(isVoiceCorrection("an error", "an edit")).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

test("the changed ranges retain the unchanged middle and keep graphemes whole", () => {
  const changes = correctedGlyphs("乙，看雨，再见👋", "甲，看雨，再见🙋🏽‍♀️");
  expect(changes.map(({ text }) => text)).toEqual(["甲", "🙋🏽‍♀️"]);
  expect(changes.map(({ start, end }) => "甲，看雨，再见🙋🏽‍♀️".slice(start, end))).toEqual(["甲", "🙋🏽‍♀️"]);
  expect(correctedGlyphs("repeat repeat", "repeat")).toEqual([]);
});

test("a marked patch keeps the same row and text node even when the persisted ID arrives", async () => {
  const before = user("这是回话的圆声转写。");
  const after = { ...before, id: "saved-id", text: "这是会话的原声转写。" };
  const view = render(<MessageList messages={[before]} />);
  const original = view.getByText(before.text);
  const text = original.firstChild!;
  markVoiceCorrection(before.text, after.text);
  view.rerender(<MessageList messages={[after]} />);
  const corrected = view.getByText(after.text);
  expect(corrected).toBe(original);
  expect(corrected.firstChild).toBe(text);
  expect(corrected.closest(ink)).not.toBeNull();
  const range = document.createRange();
  range.selectNodeContents(corrected);
  const selection = document.getSelection()!;
  selection.addRange(range);
  try {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    expect(corrected.closest(ink)).toBeNull();
    expect(selection.toString()).toBe(after.text);
  } finally {
    selection.removeAllRanges();
  }
});

test("marked text shown on first paint or in another row or thread has no animation", () => {
  const before = user("只是圆话", { id: "one", voice: true });
  const after = { ...before, text: "只是原话" };
  markVoiceCorrection(before.text, after.text);
  const view = render(<MessageList messages={[after]} stickKey="a" />);
  expect(view.container.querySelector(ink)).toBeNull();
  view.rerender(<MessageList messages={[before]} stickKey="a" />);
  view.rerender(<MessageList messages={[after]} stickKey="b" />);
  expect(view.container.querySelector(ink)).toBeNull();
  view.rerender(<MessageList messages={[before]} stickKey="b" />);
  view.rerender(<MessageList messages={[{ ...after, id: "two" }]} stickKey="b" />);
  expect(view.container.querySelector(ink)).toBeNull();
});

test("ASR previews keep VoiceWords, whereas unmarked or unchanged settled rows stay plain", () => {
  const before = user("话声", { id: "preview", voice: true, voicePreview: true });
  const after = user("原声", { id: "preview", voice: true });
  const view = render(<MessageList messages={[before]} />);
  expect(view.container.querySelector("[data-voice-tail]")).not.toBeNull();
  markVoiceCorrection(before.text, after.text);
  view.rerender(<MessageList messages={[{ ...after, voicePreview: true }]} />);
  expect(view.container.querySelector("[data-voice-tail]")).not.toBeNull();
  view.rerender(<MessageList messages={[after]} />);
  expect(view.container.querySelector("[data-voice-tail]")).toBeNull();
  expect(view.container.querySelector(ink)).toBeNull();
  view.rerender(<MessageList messages={[{ ...after, text: "不用标记" }]} />);
  expect(view.container.querySelector(ink)).toBeNull();
  view.rerender(<MessageList messages={[{ ...after, text: "不用标记" }]} />);
  expect(view.container.querySelector(ink)).toBeNull();
});

test("reduced motion presents the full correction immediately", () => {
  const matches = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(matches, "matches", { value: true });
  const media = spyOn(window, "matchMedia").mockReturnValue(matches);
  try {
    const before = user("零听");
    const after = { ...before, text: "聆听" };
    const view = render(<MessageList messages={[before]} />);
    markVoiceCorrection(before.text, after.text);
    view.rerender(<MessageList messages={[after]} />);
    expect(view.getByText(after.text).closest(ink)).toBeNull();
  } finally {
    media.mockRestore();
  }
});
