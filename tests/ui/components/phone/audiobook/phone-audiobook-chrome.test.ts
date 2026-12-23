import { expect, test } from "bun:test";
import {
  AUDIOBOOK_TAP_HINT_KEY,
  chromePinned,
  clearBoardHint,
  isChromeTap,
  isDrag,
  nextRate,
  NO_BOARD_HINT,
  observeBoardCard,
  takeAudiobookTapHint,
} from "../../../../../src/ui/components/phone/audiobook/phone-audiobook-chrome";
import { useDom } from "../../../../support/dom";

await useDom();

test("the bars are pinned while paused, asking, or in the sheet", () => {
  expect(chromePinned({ playing: true, qaOpen: false, sheetOpen: false })).toBe(false);
  expect(chromePinned({ playing: false, qaOpen: false, sheetOpen: false })).toBe(true);
  expect(chromePinned({ playing: true, qaOpen: true, sheetOpen: false })).toBe(true);
  expect(chromePinned({ playing: true, qaOpen: false, sheetOpen: true })).toBe(true);
});

test("a tap on lecture text toggles the bars; a tap on a control does not", () => {
  const root = document.createElement("div");
  root.innerHTML = `
    <p id="text"><span id="word">words</span></p>
    <button id="btn"><svg id="glyph"></svg></button>
    <form><input id="field" /></form>
    <span role="button" id="role">x</span>
    <div data-own-tap><span id="owned">y</span></div>`;
  document.body.appendChild(root);
  const at = (id: string) => root.querySelector(`#${id}`);
  expect(isChromeTap(at("text"))).toBe(true);
  expect(isChromeTap(at("word"))).toBe(true);
  expect(isChromeTap(at("glyph"))).toBe(false);
  expect(isChromeTap(at("field"))).toBe(false);
  expect(isChromeTap(at("role"))).toBe(false);
  expect(isChromeTap(at("owned"))).toBe(false);
  expect(isChromeTap(null)).toBe(true);
  root.remove();
});

test("a small wobble is still a tap", () => {
  expect(isDrag(4, -6)).toBe(false);
  expect(isDrag(0, 14)).toBe(true);
  expect(isDrag(-11, 0)).toBe(true);
});

test("the rate key cycles 1.0x, 1.2x, 1.5x and wraps", () => {
  expect(nextRate(1)).toBe(1.2);
  expect(nextRate(1.2)).toBe(1.5);
  expect(nextRate(1.5)).toBe(1);
  expect(nextRate(0.8)).toBe(1);
});

test("the board hint skips the opening card and flags each new card once", () => {
  let state = observeBoardCard(NO_BOARD_HINT, "thesis");
  expect(state.hint).toBeNull();
  expect(state.primed).toBe(true);

  state = observeBoardCard(state, "thesis");
  expect(state.hint).toBeNull();

  state = observeBoardCard(state, "chain");
  expect(state.hint).toBe("chain");

  state = clearBoardHint(state);
  expect(state.hint).toBeNull();

  // Back to a card already shown: no news.
  state = observeBoardCard(state, "thesis");
  expect(state.hint).toBeNull();

  // A sentence with no card leaves the record alone.
  expect(observeBoardCard(state, undefined)).toBe(state);
});

test("the tap hint is said once per device, and every time when storage refuses", () => {
  const data = new Map<string, string>();
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  expect(takeAudiobookTapHint(store)).toBe(true);
  expect(data.get(AUDIOBOOK_TAP_HINT_KEY)).toBe("1");
  expect(takeAudiobookTapHint(store)).toBe(false);

  const refusing = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota");
    },
  };
  expect(takeAudiobookTapHint(refusing)).toBe(true);
  expect(takeAudiobookTapHint(refusing)).toBe(true);
  expect(takeAudiobookTapHint(null)).toBe(true);
});
