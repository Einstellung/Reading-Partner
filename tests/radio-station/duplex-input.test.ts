import { expect, test } from "bun:test";
import { createDuplexInput } from "../../src/radio-station";
import {
  createNativeConversation,
  type ConversationBridge,
  type ConversationEvent,
} from "../../src/voice/conversation";
import { createVoiceArbiter } from "../../src/voice/arbiter";

function fakeBridge() {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  let emit: ((e: ConversationEvent) => void) | null = null;
  let unregisters = 0;

  const bridge: ConversationBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      return undefined as T;
    },
    async subscribe(_plugin, _event, cb) {
      emit = cb;
      return {
        async unregister() {
          unregisters += 1;
        },
      };
    },
  };

  return {
    bridge,
    calls,
    emit: (e: ConversationEvent) => emit?.(e),
    unregisters: () => unregisters,
  };
}

test("duplex input acquires radio duplex lease, streams partials and utterances, and yields to calls", async () => {
  const arbiter = createVoiceArbiter();
  const fake = fakeBridge();
  const source = createNativeConversation(
    { owner: "radio", locale: "zh-CN", allowBackground: true },
    fake.bridge,
    arbiter,
  );

  const partials: string[] = [];
  const utterances: string[] = [];
  let bargeIns = 0;
  const states: boolean[] = [];

  const duplex = createDuplexInput({
    conversation: source,
    onPartial: (t) => partials.push(t),
    onBargeIn: () => {
      bargeIns += 1;
    },
    onUtterance: (t) => utterances.push(t),
    onStateChange: (running) => states.push(running),
  });

  expect(await duplex.start()).toBe(true);
  expect(duplex.isRunning()).toBe(true);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "duplex" });

  fake.emit({ kind: "speech-partial", turn: 1, text: "为什么" });
  fake.emit({
    kind: "speech-stop",
    turn: 1,
    cut: { utterance: 1, sentence: 0, charOffset: 2, playedMs: 120 },
  });
  fake.emit({ kind: "speech-end", turn: 1, text: " 为什么顺差会扩大？ ", silentMs: 700 });

  expect(partials).toEqual(["为什么", ""]);
  expect(bargeIns).toBe(1);
  expect(utterances).toEqual(["为什么顺差会扩大？"]);

  // An incoming phone call preempts radio duplex cleanly.
  const callLease = await arbiter.acquire({ owner: "call", mode: "duplex" });
  expect(callLease).not.toBeNull();
  expect(arbiter.current()).toEqual({ owner: "call", mode: "duplex" });
  await Promise.resolve();
  expect(fake.calls).toEqual([
    {
      command: "plugin:voice|start_conversation",
      args: { locale: "zh-CN", contextualStrings: undefined, allowBackground: true },
    },
    { command: "plugin:voice|stop_conversation", args: undefined },
  ]);
  await callLease!.release();
  await duplex.stop();
  expect(states[0]).toBe(true);
});

test("duplex input returns false cleanly when no native conversation source exists", async () => {
  const duplex = createDuplexInput({
    conversation: null,
    onUtterance: () => {},
  });
  expect(await duplex.start()).toBe(false);
  expect(duplex.isRunning()).toBe(false);
  await duplex.stop();
});

test("native interrupted state calls source.stop, unregisters listener, releases lease, and reports reason", async () => {
  const arbiter = createVoiceArbiter();
  const fake = fakeBridge();
  const source = createNativeConversation(
    { owner: "radio", locale: "zh-CN", allowBackground: true },
    fake.bridge,
    arbiter,
  );

  const states: Array<[boolean, string | undefined]> = [];
  const duplex = createDuplexInput({
    conversation: source,
    onUtterance: () => {},
    onStateChange: (running, reason) => states.push([running, reason]),
  });

  expect(await duplex.start()).toBe(true);
  fake.emit({ kind: "state", turn: 0, running: true, reason: "opened" });
  fake.emit({ kind: "state", turn: 0, running: false, reason: "interrupted" });
  await Promise.resolve();
  await Promise.resolve();

  expect(duplex.isRunning()).toBe(false);
  expect(fake.unregisters()).toBe(1);
  expect(arbiter.current()).toBeNull();
  expect(states).toEqual([
    [true, "opened"],
    [false, "interrupted"],
  ]);
  expect(fake.calls.map((c) => c.command)).toEqual([
    "plugin:voice|start_conversation",
    "plugin:voice|stop_conversation",
  ]);
});

test("stale pre-open released state does not tear down an opening duplex session", async () => {
  const arbiter = createVoiceArbiter();
  const fake = fakeBridge();
  const source = createNativeConversation(
    { owner: "radio", locale: "zh-CN" },
    fake.bridge,
    arbiter,
  );

  const states: Array<[boolean, string | undefined]> = [];
  const duplex = createDuplexInput({
    conversation: source,
    onUtterance: () => {},
    onStateChange: (running, reason) => states.push([running, reason]),
  });

  expect(await duplex.start()).toBe(true);
  fake.emit({ kind: "state", turn: 0, running: false, reason: "released" });
  expect(duplex.isRunning()).toBe(true);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "duplex" });
  expect(states).toEqual([[true, "opened"]]);
  await duplex.stop();
});
