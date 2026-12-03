import { expect, test } from "bun:test";
import { Type } from "typebox";

import type { AgentTool } from "../../../../src/legion/durable/contract";
import type { CallNote, CallTask } from "../../../../src/soul/think/contract";
import type { CallBack } from "../../../../src/soul/voice/front/backend";
import { createCascadeFront } from "../../../../src/soul/voice/front/cascade";
import type { FrontModel, FrontModelRequest } from "../../../../src/soul/voice/front/model";

function makeHarness() {
  const list: CallTask[] = [];
  const tool: AgentTool = {
    name: "delegate",
    label: () => "Handing it over",
    effect: "write",
    description: "",
    parameters: Type.Object({}),
    execute: async () => "ok",
  };
  const backend: CallBack = {
    delegateTool: () => tool,
    cancel: async () => ({ ok: true }),
    tasks: () => list,
    text: async () => null,
    told: async () => true,
    subscribe: (_fn: (note: CallNote) => void) => () => {},
  };
  const requests: FrontModelRequest[] = [];
  const written: { key: string; text: string }[] = [];
  const model: FrontModel = async (req) => {
    requests.push(req);
    req.onText("收到");
  };
  const front = createCascadeFront({
    model,
    backend,
    place: () => "At the door.",
    write: (line) => written.push({ key: line.key, text: line.text }),
    filler: { play: async () => false },
    locale: "zh-CN",
    marks: () => {},
    onShow: () => {},
  });
  return { front, requests, written };
}

test("uncertain spans are injected transiently for that turn and never written to the thread", async () => {
  const { front, requests, written } = makeHarness();
  await front.open({} as never);
  front.transcript.begin();

  front.event({
    kind: "speech-end",
    turn: 1,
    text: "他斯莫尼在哪里",
    silentMs: 500,
    uncertain: [{ text: "他斯莫尼", confidence: 0.31 }],
  });
  front.transcript.record({ turn: 1, role: "user", text: "他斯莫尼在哪里", interrupted: false });

  await front.model.ask({
    turn: 1,
    text: "他斯莫尼在哪里",
    signal: new AbortController().signal,
    onDelta: () => {},
    onActivity: () => {},
  });

  expect(requests).toHaveLength(1);
  expect(requests[0]!.messages[requests[0]!.messages.length - 1]).toEqual({
    role: "user",
    text: "他斯莫尼在哪里\n[ASR low-confidence: 他斯莫尼]",
  });
  expect(written.every((entry) => !entry.text.includes("[ASR low-confidence:"))).toBe(true);
  front.transcript.record({ turn: 1, role: "ai", text: "好的", interrupted: false });

  // Next clean turn must not carry the previous turn's hint.
  front.event({
    kind: "speech-end",
    turn: 2,
    text: "那旁边呢",
    silentMs: 500,
  });
  front.transcript.record({ turn: 2, role: "user", text: "那旁边呢", interrupted: false });
  await front.model.ask({
    turn: 2,
    text: "那旁边呢",
    signal: new AbortController().signal,
    onDelta: () => {},
    onActivity: () => {},
  });

  expect(requests[1]!.messages[requests[1]!.messages.length - 1]).toEqual({
    role: "user",
    text: "那旁边呢",
  });

  // transcript.begin() clears stale turn uncertainty maps.
  front.event({
    kind: "speech-end",
    turn: 3,
    text: "模糊词",
    silentMs: 500,
    uncertain: [{ text: "模糊词", confidence: 0.2 }],
  });
  front.transcript.begin();
  front.transcript.record({ turn: 3, role: "user", text: "模糊词", interrupted: false });
  await front.model.ask({
    turn: 3,
    text: "模糊词",
    signal: new AbortController().signal,
    onDelta: () => {},
    onActivity: () => {},
  });

  expect(requests[2]!.messages[requests[2]!.messages.length - 1]).toEqual({
    role: "user",
    text: "模糊词",
  });
});
