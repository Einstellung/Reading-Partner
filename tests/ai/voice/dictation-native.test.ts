// The wire contract with the voice plugin: command strings, argument keys,
// the dictation event and the optional recording on the stop reply.
// None of it is checked by anything else — nativeDictation() answers null off
// iOS, so under bun the class is never built — and every one of these strings
// has to match a Swift selector or a Rust command name that no compiler
// compares it to. A typo here is a device build to find out.
//
// The bridge is a parameter rather than a mocked module on purpose: mock.module
// rewrites the whole worker's registry and does not roll back
// (docs/pitfall/119), and @tauri-apps/api/core is imported by half the app.
//
// Run: bun test tests/ai/voice/dictation-native.test.ts

import { afterEach, expect, test } from "bun:test";
import {
  createNativeDictation,
  releaseDictationMicrophone,
  type DictationBridge,
  type DictationEvent,
} from "../../../src/ai/voice/dictation";
import { resetVoiceArbiter, voiceArbiter } from "../../../src/voice/arbiter";

afterEach(resetVoiceArbiter);

interface Call {
  command: string;
  args?: Record<string, unknown>;
}

function bridge(answers: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const subscriptions: { plugin: string; event: string }[] = [];
  let unregistered = 0;
  let emit: ((e: DictationEvent) => void) | null = null;

  const it: DictationBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      if (answers[command] instanceof Error) throw answers[command];
      return answers[command] as T;
    },
    async subscribe(plugin, event, cb) {
      subscriptions.push({ plugin, event });
      emit = cb;
      return {
        async unregister() {
          unregistered += 1;
        },
      };
    },
  };

  return {
    it,
    calls,
    subscriptions,
    fire: (e: DictationEvent) => emit?.(e),
    unregistered: () => unregistered,
  };
}

test("start subscribes to the plugin's dictation event before it invokes", async () => {
  const b = bridge();
  const source = createNativeDictation({}, b.it);
  await source.start(() => {});

  expect(b.subscriptions).toEqual([{ plugin: "voice", event: "dictation" }]);
  expect(b.calls[0].command).toBe("plugin:voice|start_dictation");
});

test("start passes locale and contextualStrings under exactly those keys", async () => {
  const b = bridge();
  const source = createNativeDictation(
    { locale: "zh-CN", contextualStrings: ["注意力", "Transformer"] },
    b.it,
  );
  await source.start(() => {});

  expect(b.calls[0].args).toEqual({
    locale: "zh-CN",
    contextualStrings: ["注意力", "Transformer"],
  });
});

// The composer never passes a locale and passes contextualStrings: undefined on
// a book with no glossary. The IPC payload is JSON.stringify'd, so both keys
// vanish and the native side receives {} — it has to treat them as absent, not
// null.
test("both start arguments are undefined when the composer omits them", async () => {
  const b = bridge();
  const source = createNativeDictation({}, b.it);
  await source.start(() => {});

  const args = b.calls[0].args as Record<string, unknown>;
  expect(args.locale).toBeUndefined();
  expect(args.contextualStrings).toBeUndefined();
  expect(JSON.stringify(args)).toBe("{}");
});

test("events reach the callback as the payload itself", async () => {
  const b = bridge();
  const seen: DictationEvent[] = [];
  const source = createNativeDictation({}, b.it);
  await source.start((e) => seen.push(e));

  b.fire({ kind: "volatile", text: "attention is all" });
  b.fire({ kind: "level", value: 0.4 });
  expect(seen).toEqual([
    { kind: "volatile", text: "attention is all" },
    { kind: "level", value: 0.4 },
  ]);
});

test("stop reads transcript off the returned object and drops the listener", async () => {
  const b = bridge({ "plugin:voice|stop_dictation": { transcript: "Attention is all you need." } });
  const source = createNativeDictation({}, b.it);
  await source.start(() => {});

  expect(await source.stop()).toBe("Attention is all you need.");
  expect(b.calls[1]).toEqual({ command: "plugin:voice|stop_dictation", args: undefined });
  expect(b.unregistered()).toBe(1);
});

test("opted-in dictation can return a WAV while stop() remains text-only", async () => {
  const result = { transcript: "Attention.", audioWavBase64: "UklGRmF1ZGlv" };
  const b = bridge({ "plugin:voice|stop_dictation": result });
  const source = createNativeDictation({ captureAudio: true }, b.it);
  await source.start(() => {});

  expect(b.calls[0].args).toHaveProperty("captureAudio", true);
  expect(await source.stopWithAudio()).toEqual(result);

  await source.start(() => {});
  expect(await source.stop()).toBe(result.transcript);
});

test("canceling an older source leaves a superseding hold running", async () => {
  const result = { transcript: "New hold.", audioWavBase64: "UklGRmF1ZGlv" };
  const b = bridge({ "plugin:voice|stop_dictation": result });
  const old = createNativeDictation({ captureAudio: true }, b.it);
  const latest = createNativeDictation({ captureAudio: true }, b.it);
  await old.start(() => {});
  await latest.start(() => {});

  await old.cancel();
  expect(b.calls.map((call) => call.command)).not.toContain("plugin:voice|cancel_dictation");
  expect(b.unregistered()).toBe(1);
  expect(await latest.stopWithAudio()).toEqual(result);
});

// A bare string would degrade to "" here and the hold would quietly fall back to
// the streamed text, which is the bug that never announces itself.
test("stop answers empty when the native side returns the wrong shape", async () => {
  const b = bridge({ "plugin:voice|stop_dictation": "Attention is all you need." });
  const source = createNativeDictation({}, b.it);
  await source.start(() => {});

  expect(await source.stop()).toBe("");
});

test("stop drops the listener even when the flush rejects", async () => {
  const b = bridge({ "plugin:voice|stop_dictation": new Error("Dictation stopped unexpectedly.") });
  const source = createNativeDictation({}, b.it);
  await source.start(() => {});

  await expect(source.stop()).rejects.toThrow("Dictation stopped unexpectedly.");
  expect(b.unregistered()).toBe(1);
});

// Named for what it checks. The ordering it used to claim — unsubscribe before
// invoke — is real in the source but unobservable here: unregister() in the real
// Tauri client only sends remove_listener and never clears the JS Channel's
// onmessage, so a faithful mock cannot stop delivering either, and swapping the
// two statements leaves this test green.
test("cancel unregisters the listener and invokes the cancel command", async () => {
  const b = bridge();
  const seen: DictationEvent[] = [];
  const source = createNativeDictation({}, b.it);
  await source.start((e) => seen.push(e));

  await source.cancel();
  expect(b.unregistered()).toBe(1);
  expect(b.calls[1]).toEqual({ command: "plugin:voice|cancel_dictation", args: undefined });
});

test("a failed start drops the listener rather than leaking one per press", async () => {
  const b = bridge({
    "plugin:voice|start_dictation": new Error("Microphone access is off. Turn it on in Settings."),
  });
  const source = createNativeDictation({}, b.it);

  await expect(source.start(() => {})).rejects.toThrow("Microphone access is off.");
  expect(b.unregistered()).toBe(1);
});

// The dictation language is a setting rather than the device's own language, and
// the whole value of that decision is that the string reaches the plugin. It
// crosses four hands to get there — settings.json, a hook in Composer.tsx, a prop on
// HoldToTalk, then DictationOptions — and nothing else checks the last one.
test("the chosen locale is what the start command carries", async () => {
  const b = bridge();
  const source = createNativeDictation({ locale: "zh-CN" }, b.it);
  await source.start(() => {});

  expect((b.calls[0].args as Record<string, unknown>).locale).toBe("zh-CN");
});

// Absent, not null. A phone told nothing follows its own preferred language,
// which is the behaviour the setting exists to override — but it is still the
// right fallback for the window before settings load.
test("no locale means the key is absent rather than null", async () => {
  const b = bridge();
  const source = createNativeDictation({ contextualStrings: ["Transformer"] }, b.it);
  await source.start(() => {});

  const args = b.calls[0].args as Record<string, unknown>;
  expect("locale" in args && args.locale !== undefined).toBe(false);
  expect(JSON.stringify(args)).toBe('{"contextualStrings":["Transformer"]}');
});

// --- letting the microphone go ----------------------------------------------
//
// The native side keeps the session, the engine and the tap standing between
// holds, and the orange indicator is lit for as long as it does. Nothing but
// this command puts it out, so the command name is load-bearing in a way the
// others are not: a typo in `stop_dictation` shows up as a hold that will not
// finish, and a typo here shows up as an indicator that stays on after the user
// has gone back to the keyboard.
//
// Off iOS it is not sent at all. `hasOnDeviceDictation()` is false under bun,
// which is what these two tests are standing on, and it is the same gate the bar
// itself is behind.
test("releasing the microphone is one command and carries no arguments", async () => {
  const b = bridge();
  await releaseDictationMicrophone(b.it);
  expect(b.calls).toEqual([{ command: "plugin:voice|release_microphone", args: undefined }]);
});

test("a release that the host rejects is swallowed", async () => {
  const b = bridge({
    "plugin:voice|release_microphone": new Error("Dictation is not available."),
  });
  // It runs in an unmount cleanup, where a rejection has nowhere to go and would
  // surface as an unhandled promise instead.
  await releaseDictationMicrophone(b.it);
});

test("dictation refuses to start during a live call and preempts radio playback", async () => {
  const callLease = await voiceArbiter.acquire({ owner: "call", mode: "duplex" });
  const b1 = bridge();
  await expect(createNativeDictation({}, b1.it).start(() => {})).rejects.toThrow(
    "Microphone is in use by an active voice call.",
  );
  expect(b1.calls).toEqual([]);
  await callLease!.release();

  let radioPreempted = 0;
  await voiceArbiter.acquire({
    owner: "radio",
    mode: "playback",
    onPreempt: () => {
      radioPreempted += 1;
    },
  });
  const b2 = bridge({ "plugin:voice|stop_dictation": { transcript: "你好" } });
  const source = createNativeDictation({}, b2.it);
  await source.start(() => {});
  expect(radioPreempted).toBe(1);
  expect(voiceArbiter.current()).toEqual({ owner: "dictation", mode: "dictation" });

  expect(await source.stop()).toBe("你好");
  expect(voiceArbiter.current()).toBeNull();
});
