import { expect, test } from "bun:test";
import {
  buildTranscriptBlocks,
  createFollowState,
  inkGlyphOpacity,
  resolveInkFrontier,
  type TranscriptEntry,
} from "../../src/radio-station";
import type { PlayheadSnapshot } from "../../src/voice/long-speech";

const sampleEntries: TranscriptEntry[] = [
  { id: "s1", index: 0, text: "第一段第一句。", groupKey: "card-1" },
  { id: "s2", index: 1, text: "第一段第二句。", groupKey: "card-1" },
  {
    id: "s3",
    index: 2,
    text: "插话之后分流。",
    groupKey: "card-1",
    exchanges: [
      {
        id: "ex-1",
        label: "插话问答",
        turns: [
          { speaker: { id: "u", label: "我", role: "user" }, text: "为什么？" },
          { speaker: { id: "ai", label: "Lumen", role: "ai" }, text: "因为产能外溢。" },
        ],
      },
    ],
  },
  { id: "s4", index: 3, text: "正在讲这一句。", groupKey: "card-2" },
  { id: "s5", index: 4, text: "下一句预览。", groupKey: "card-2" },
  { id: "s6", index: 5, text: "剧透隐藏句。", groupKey: "card-2" },
];

test("buildTranscriptBlocks renders progressive anti-spoiler stream with prose grouping and exchanges break", () => {
  const blocks = buildTranscriptBlocks(sampleEntries, {
    activeIndex: 3,
    mode: "progressive",
    holdPreview: false,
  });

  expect(blocks.map((b) => [b.kind, b.kind === "prose" ? b.items.map((i) => i.id) : b.item.id])).toEqual([
    ["prose", ["s1", "s2", "s3"]],
    ["active", "s4"],
    ["preview", "s5"],
  ]);

  // Holding preview suppresses s5 when QA drawer is open
  const held = buildTranscriptBlocks(sampleEntries, {
    activeIndex: 3,
    mode: "progressive",
    holdPreview: true,
  });
  expect(held.some((b) => b.kind === "preview")).toBe(false);
});

test("buildTranscriptBlocks renders all entries in full mode and splits on groupKey/speaker changes", () => {
  const full = buildTranscriptBlocks(sampleEntries, {
    activeIndex: 3,
    mode: "full",
  });
  expect(full.map((b) => [b.kind, b.kind === "prose" ? b.items.map((i) => i.id) : b.item.id])).toEqual([
    ["prose", ["s1", "s2", "s3"]],
    ["active", "s4"],
    ["prose", ["s5", "s6"]],
  ]);
});

test("createFollowState switches cleanly between following and detached", () => {
  const follow = createFollowState("following");
  expect(follow.isFollowing()).toBe(true);
  expect(follow.onUserScroll(true)).toBe("detached");
  expect(follow.isFollowing()).toBe(false);
  expect(follow.jumpToLive()).toBe("following");
  expect(follow.isFollowing()).toBe(true);
  expect(follow.onUserScroll(false)).toBe("following");
});

test("resolveInkFrontier and inkGlyphOpacity track authoritative playhead linearly", () => {
  const playhead: PlayheadSnapshot = {
    status: "playing",
    index: 3,
    segmentId: "s4",
    startedAtMs: 1000,
    durationMs: 1000,
    rate: 1,
    error: null,
  };
  const frontier = resolveInkFrontier(playhead, "s4", 1500, 10);
  expect(frontier).toBeCloseTo((10 + 3.5) * 0.5, 5);
  expect(resolveInkFrontier(playhead, "other", 1500, 10)).toBeNull();

  expect(inkGlyphOpacity(0, 0, true)).toBe(0.88);
  expect(inkGlyphOpacity(5, 0, false)).toBe(1);
  expect(inkGlyphOpacity(5, 10, false)).toBe(0.28);
});
