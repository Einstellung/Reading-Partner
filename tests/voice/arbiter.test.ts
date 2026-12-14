import { expect, test } from "bun:test";
import { createVoiceArbiter } from "../../src/voice/arbiter";

test("starts idle and reports owner/mode accurately across transitions", async () => {
  const arbiter = createVoiceArbiter();
  let notifications = 0;
  const unsub = arbiter.subscribe(() => {
    notifications += 1;
  });

  expect(arbiter.current()).toBeNull();
  expect(arbiter.isCallHeld()).toBe(false);
  expect(arbiter.isOwnerActive("radio")).toBe(false);

  const radio = await arbiter.acquire({ owner: "radio", mode: "playback" });
  expect(radio).not.toBeNull();
  expect(radio?.active).toBe(true);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });
  expect(arbiter.isOwnerActive("radio")).toBe(true);

  await radio!.release();
  expect(radio?.active).toBe(false);
  expect(arbiter.current()).toBeNull();
  expect(notifications).toBe(2);

  unsub();
  await arbiter.acquire({ owner: "dictation", mode: "dictation" });
  expect(notifications).toBe(2);
});

test("dictation preempts radio playback and blocks radio while active", async () => {
  const arbiter = createVoiceArbiter();
  const events: string[] = [];

  const radio = await arbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: async () => {
      await Promise.resolve();
      events.push("radio-preempted");
    },
  });
  expect(radio).not.toBeNull();

  const dictation = await arbiter.acquire({
    owner: "dictation",
    mode: "dictation",
    onPreempt: () => {
      events.push("dictation-preempted");
    },
  });
  expect(dictation).not.toBeNull();
  expect(events).toEqual(["radio-preempted"]);
  expect(radio?.active).toBe(false);
  expect(arbiter.current()).toEqual({ owner: "dictation", mode: "dictation" });

  // Radio cannot preempt active dictation.
  const denied = await arbiter.acquire({ owner: "radio", mode: "playback" });
  expect(denied).toBeNull();
  expect(arbiter.current()).toEqual({ owner: "dictation", mode: "dictation" });

  await dictation!.release();
  expect(arbiter.current()).toBeNull();
});

test("call preempts radio and dictation, synchronously marks isCallHeld, and blocks non-call owners", async () => {
  const arbiter = createVoiceArbiter();
  let finishPreempt!: () => void;
  const preemptPending = new Promise<void>((resolve) => {
    finishPreempt = resolve;
  });

  await arbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: () => preemptPending,
  });

  const callPromise = arbiter.acquire({ owner: "call", mode: "duplex" });
  // Immediately held synchronously before onPreempt settles (pitfall/1019).
  expect(arbiter.isCallHeld()).toBe(true);

  // Dictation and radio are refused while call is active or pending.
  const deniedDictation = await arbiter.acquire({ owner: "dictation", mode: "dictation" });
  const deniedRadio = await arbiter.acquire({ owner: "radio", mode: "playback" });
  expect(deniedDictation).toBeNull();
  expect(deniedRadio).toBeNull();

  finishPreempt();
  const call = await callPromise;
  expect(call).not.toBeNull();
  expect(arbiter.current()).toEqual({ owner: "call", mode: "duplex" });

  await call!.release();
  expect(arbiter.isCallHeld()).toBe(false);
  expect(arbiter.current()).toBeNull();
});

test("holdCall token blocks dictation and radio until released", async () => {
  const arbiter = createVoiceArbiter();
  const releaseHold = arbiter.holdCall();
  expect(arbiter.isCallHeld()).toBe(true);
  expect(arbiter.current()).toEqual({ owner: "call", mode: "duplex" });

  expect(await arbiter.acquire({ owner: "dictation", mode: "dictation" })).toBeNull();
  expect(await arbiter.acquire({ owner: "radio", mode: "playback" })).toBeNull();

  releaseHold();
  expect(arbiter.isCallHeld()).toBe(false);
  expect(arbiter.current()).toBeNull();

  const radio = await arbiter.acquire({ owner: "radio", mode: "playback" });
  expect(radio).not.toBeNull();
});

test("new radio preempts old radio and stale release does not clear new lease", async () => {
  const arbiter = createVoiceArbiter();
  let preempted = 0;

  const first = await arbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: () => {
      preempted += 1;
    },
  });
  const second = await arbiter.acquire({ owner: "radio", mode: "playback" });

  expect(preempted).toBe(1);
  expect(first?.active).toBe(false);
  expect(second?.active).toBe(true);

  await first!.release();
  expect(second?.active).toBe(true);
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });
});

test("lease.upgrade switches mode atomically without firing onPreempt", async () => {
  const arbiter = createVoiceArbiter();
  let preempts = 0;
  let changes = 0;
  arbiter.subscribe(() => {
    changes += 1;
  });

  const lease = await arbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: () => {
      preempts += 1;
    },
  });
  expect(changes).toBe(1);

  await lease!.upgrade("duplex");
  expect(lease?.mode).toBe("duplex");
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "duplex" });
  expect(preempts).toBe(0);
  expect(changes).toBe(2);

  await lease!.upgrade("playback");
  expect(lease?.mode).toBe("playback");
  expect(arbiter.current()).toEqual({ owner: "radio", mode: "playback" });
  expect(preempts).toBe(0);
  expect(changes).toBe(3);
});

test("throwing onPreempt does not wedge the arbiter and overlapping calls stay held", async () => {
  const arbiter = createVoiceArbiter();
  await arbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: () => {
      throw new Error("boom");
    },
  });

  const firstCall = await arbiter.acquire({ owner: "call", mode: "duplex" });
  expect(firstCall).not.toBeNull();
  expect(arbiter.isCallHeld()).toBe(true);

  const secondCallPromise = arbiter.acquire({ owner: "call", mode: "duplex" });
  expect(arbiter.isCallHeld()).toBe(true);
  const secondCall = await secondCallPromise;
  expect(secondCall).not.toBeNull();

  await firstCall!.release();
  expect(arbiter.isCallHeld()).toBe(true);
  await secondCall!.release();
  expect(arbiter.isCallHeld()).toBe(false);
});
