// Which machine hears the rehearsal
// (src/reading/rehearsal/transcript-source.ts). On-device dictation is chosen
// where supported, and hosts without it return null (pages only).
// Run: ./scripts/t.sh

import { expect, test } from "bun:test";
import { chooseTranscriptSource } from "../../../src/reading/rehearsal/transcript-source";
import type { TranscriptSource } from "../../../src/reading/rehearsal/source";

const stub = (): TranscriptSource => ({
  start: async () => {},
  cut: () => {},
  stop: async () => {},
});

function hosts(opts: {
  onDevice: boolean;
  dictated?: TranscriptSource | null;
}) {
  const calls = { dictated: 0 };
  const host = {
    onDevice: opts.onDevice,
    dictated: async () => {
      calls.dictated++;
      return opts.dictated ?? null;
    },
  };
  return { host, calls };
}

test("a host that transcribes on device uses dictated source", async () => {
  const onDevice = stub();
  const h = hosts({ onDevice: true, dictated: onDevice });
  expect(await chooseTranscriptSource(h.host)).toBe(onDevice);
  expect(h.calls).toEqual({ dictated: 1 });
});

test("a host without on-device dictation returns null without touching dictated", async () => {
  const h = hosts({ onDevice: false, dictated: stub() });
  expect(await chooseTranscriptSource(h.host)).toBeNull();
  expect(h.calls).toEqual({ dictated: 0 });
});

test("an on-device host returning null is a run with no words", async () => {
  const h = hosts({ onDevice: true, dictated: null });
  expect(await chooseTranscriptSource(h.host)).toBeNull();
  expect(h.calls.dictated).toBe(1);
});
