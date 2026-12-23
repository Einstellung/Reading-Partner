import { expect, test } from "bun:test";
import { classifyAudiobookUtterance } from "../../../src/reading/audiobook";

test("ignores empty utterances and short backchannels during lecture playback", () => {
  expect(classifyAudiobookUtterance("", { qaOpen: false })).toEqual({ kind: "ignore" });
  expect(classifyAudiobookUtterance("嗯嗯", { qaOpen: false })).toEqual({ kind: "ignore" });
  expect(classifyAudiobookUtterance("hmm", { qaOpen: false })).toEqual({ kind: "ignore" });
});

test("recognizes hands-free playback commands without opening Q&A", () => {
  expect(classifyAudiobookUtterance("暂停一下", { qaOpen: false })).toEqual({
    kind: "question",
    question: "暂停一下",
  });
  expect(classifyAudiobookUtterance("暂停", { qaOpen: false })).toEqual({ kind: "pause" });
  expect(classifyAudiobookUtterance("下一幕", { qaOpen: false })).toEqual({ kind: "next_act" });
  expect(classifyAudiobookUtterance("上一幕", { qaOpen: false })).toEqual({ kind: "prev_act" });
  expect(classifyAudiobookUtterance("再讲一遍", { qaOpen: false })).toEqual({ kind: "repeat" });
  expect(classifyAudiobookUtterance("讲快点", { qaOpen: false })).toEqual({ kind: "faster" });
  expect(classifyAudiobookUtterance("讲慢点", { qaOpen: false })).toEqual({ kind: "slower" });
  expect(classifyAudiobookUtterance("记一下", { qaOpen: false })).toEqual({ kind: "star" });
  expect(classifyAudiobookUtterance("收起", { qaOpen: false })).toEqual({ kind: "minimize" });
});

test("treats spoken questions during playback as Q&A interrupts", () => {
  expect(
    classifyAudiobookUtterance("为什么国内储蓄率高会变成对外顺差？", { qaOpen: false }),
  ).toEqual({
    kind: "question",
    question: "为什么国内储蓄率高会变成对外顺差？",
  });
});

test("inside a question, acknowledgements go to the model rather than a phrase list", () => {
  // Whether "懂了" closes the question or leads into the next one is the
  // answering model's call (qa.ts AUDIOBOOK_RESUME_TOKEN).
  for (const phrase of [
    "OK，我懂了",
    "好的明白了",
    "懂了，继续讲书",
    "Got it, continue",
    "我懂了顺差，但是为什么美国愿意一直吸收资本？",
  ]) {
    expect(classifyAudiobookUtterance(phrase, { qaOpen: true })).toEqual({
      kind: "question",
      question: phrase,
    });
  }
  expect(classifyAudiobookUtterance("下一幕", { qaOpen: true })).toEqual({ kind: "next_act" });
  expect(classifyAudiobookUtterance("收起", { qaOpen: true })).toEqual({ kind: "minimize" });
});
