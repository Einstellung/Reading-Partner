import { afterEach, expect, test } from "bun:test";
import type { TranscriptEntry } from "../../../../src/radio-station";
import type { PlayheadSnapshot } from "../../../../src/voice/long-speech";
import { useDom } from "../../../support/dom";

const { cleanup, fireEvent, render } = await useDom();
const { TranscriptStage } = await import(
  "../../../../src/ui/components/transcript/index"
);

afterEach(cleanup);

const ENTRIES: TranscriptEntry[] = [
  { id: "e0", index: 0, text: "已讲过第一句。", groupKey: "g1" },
  { id: "e1", index: 1, text: "正在播放的十个字内容。", groupKey: "g1" },
  { id: "e2", index: 2, text: "下一句预览内容。", groupKey: "g1" },
  { id: "e3", index: 3, text: "最后尚未读到的内容。", groupKey: "g2" },
];

test("TranscriptStage respects progressive vs full modes and supports click-to-seek", () => {
  const sought: number[] = [];
  const { container, rerender } = render(
    <TranscriptStage
      title="测试电台"
      entries={ENTRIES}
      activeIndex={1}
      mode="progressive"
      playing={false}
      onSeek={(idx) => sought.push(idx)}
    />,
  );

  expect(container.querySelector('[data-transcript="stage"]')?.getAttribute("data-transcript-mode")).toBe("progressive");
  expect(container.querySelector('[data-transcript-entry="e0"]')).not.toBeNull();
  expect(container.querySelector('[data-transcript-entry="e1"]')).not.toBeNull();
  expect(container.querySelector('[data-transcript-entry="e2"]')?.getAttribute("data-transcript-preview")).toBe("true");
  expect(container.querySelector('[data-transcript-entry="e3"]')).toBeNull();

  const seekTarget = container.querySelector('[data-transcript-seek="e0"]') as HTMLElement;
  fireEvent.click(seekTarget);
  expect(sought).toEqual([0]);

  rerender(
    <TranscriptStage
      title="测试电台"
      entries={ENTRIES}
      activeIndex={1}
      mode="full"
      playing={false}
      onSeek={(idx) => sought.push(idx)}
    />,
  );
  expect(container.querySelector('[data-transcript-entry="e3"]')).not.toBeNull();
  expect(container.querySelector('[data-transcript-preview="true"]')).toBeNull();
});

test("TranscriptStage locks character ink progress to authoritative playhead and offers jump-to-live on scroll", () => {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const playhead: PlayheadSnapshot = {
    status: "playing",
    index: 1,
    segmentId: "e1",
    startedAtMs: now - 500,
    durationMs: 1000,
    rate: 1,
    error: null,
  };

  const { container } = render(
    <TranscriptStage
      entries={ENTRIES}
      activeIndex={1}
      mode="progressive"
      playing
      playhead={playhead}
    />,
  );

  const activeSpans = container.querySelectorAll(
    '[data-transcript-entry="e1"] [data-transcript-seek="e1"] > span',
  );
  expect(activeSpans.length).toBe(Array.from("正在播放的十个字内容。").length);
  // Halfway through duration -> leading glyph inked (opacity 1), trailing glyph still mist (0.28)
  expect((activeSpans[0] as HTMLElement).style.opacity).toBe("1");
  expect((activeSpans[activeSpans.length - 1] as HTMLElement).style.opacity).toBe("0.28");

  // User scrolls manually away from active block -> jump-to-live pill appears and resets on click
  const scroller = container.querySelector('[data-transcript="scroll"]') as HTMLElement;
  Object.defineProperty(scroller, "scrollTop", { value: 180, configurable: true });
  fireEvent.scroll(scroller);

  expect(container.querySelector('[data-transcript="stage"]')?.getAttribute("data-transcript-detached")).toBe("true");
  const jumpBtn = container.querySelector('[data-transcript-action="jump-to-live"]') as HTMLButtonElement;
  expect(jumpBtn).not.toBeNull();
  fireEvent.click(jumpBtn);
  expect(container.querySelector('[data-transcript="stage"]')?.getAttribute("data-transcript-detached")).toBe("false");
});
