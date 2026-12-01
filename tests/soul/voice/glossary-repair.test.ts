import { expect, test } from "bun:test";

import type { ConversationEvent } from "../../../src/soul/voice/conversation";
import {
  formatUncertainHint,
  mergeContextualStrings,
  repairLowConfidenceText,
  withLowConfidenceRepair,
} from "../../../src/soul/voice/glossary-repair";

test("mergeContextualStrings preserves priority order, trims, dedupes, and caps", () => {
  expect(
    mergeContextualStrings(
      ["  Transformer  ", "", "Self-Attention"],
      ["Transformer", "Multi-Head", "x".repeat(120)],
    ),
  ).toEqual(["Transformer", "Self-Attention", "Multi-Head", "x".repeat(100)]);

  const large = Array.from({ length: 130 }, (_, i) => `Term${i}`);
  const merged = mergeContextualStrings(large);
  expect(merged).toHaveLength(100);
  expect(merged[0]).toBe("Term0");
  expect(merged[99]).toBe("Term99");
});

test("repairLowConfidenceText fixes mangled Latin proper nouns including in CJK text", () => {
  const repaired = repairLowConfidenceText(
    "帮我解释Transfomer的原理",
    [{ text: "Transfomer", confidence: 0.31 }],
    ["Transformer", "Attention Is All You Need"],
  );
  expect(repaired.text).toBe("帮我解释Transformer的原理");
  expect(repaired.remainingUncertain).toEqual([]);
});

test("repairLowConfidenceText drops verified exact glossary matches and ignores >= 0.5 spans", () => {
  const verified = repairLowConfidenceText(
    "Open Transformer next",
    [
      { text: "Transformer", confidence: 0.42 },
      { text: "next", confidence: 0.65 },
    ],
    ["Transformer"],
  );
  expect(verified.text).toBe("Open Transformer next");
  expect(verified.remainingUncertain).toEqual([]);
});

test("repairLowConfidenceText preserves ambiguous ties and non-Latin homophones for front hints", () => {
  const tied = repairLowConfidenceText(
    "Check Bat next",
    [{ text: "Bat", confidence: 0.25 }],
    ["Cat", "Hat"],
  );
  expect(tied.text).toBe("Check Bat next");
  expect(tied.remainingUncertain).toEqual([{ text: "Bat", confidence: 0.25 }]);

  const cjkHomophone = repairLowConfidenceText(
    "他斯莫尼在哪里",
    [{ text: "他斯莫尼", confidence: 0.2 }],
    ["Tasmania"],
  );
  expect(cjkHomophone.text).toBe("他斯莫尼在哪里");
  expect(cjkHomophone.remainingUncertain).toEqual([{ text: "他斯莫尼", confidence: 0.2 }]);
});

test("formatUncertainHint formats unique low-confidence spans or returns null", () => {
  expect(formatUncertainHint([])).toBeNull();
  expect(formatUncertainHint([{ text: "fine", confidence: 0.5 }])).toBeNull();
  expect(
    formatUncertainHint([
      { text: "他斯莫尼", confidence: 0.3 },
      { text: "他斯莫尼", confidence: 0.2 },
      { text: "Bat", confidence: 0.4 },
    ]),
  ).toBe("[ASR low-confidence: 他斯莫尼, Bat]");
});

test("withLowConfidenceRepair updates speech-end and final and leaves other events untouched", () => {
  const end: ConversationEvent = {
    kind: "speech-end",
    turn: 2,
    text: "See Tasmany",
    silentMs: 600,
    uncertain: [{ text: "Tasmany", confidence: 0.2 }],
  };
  const fixedEnd = withLowConfidenceRepair(end, ["Tasmania"]);
  expect(fixedEnd).toEqual({
    kind: "speech-end",
    turn: 2,
    text: "See Tasmania",
    silentMs: 600,
  });

  const lateFinal: ConversationEvent = {
    kind: "final",
    turn: 2,
    text: "and 他斯莫尼",
    range: { startMs: 100, endMs: 250 },
    uncertain: [{ text: "他斯莫尼", confidence: 0.35 }],
  };
  expect(withLowConfidenceRepair(lateFinal, ["Tasmani"])).toEqual(lateFinal);

  const duck: ConversationEvent = { kind: "speech-duck", turn: 3 };
  expect(withLowConfidenceRepair(duck, ["Tasmani"])).toBe(duck);
});
