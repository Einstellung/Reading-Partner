// Whether a native call is starting or up, and what that means for a hold bar
// going away (src/ai/voice/call-signal.ts, docs/pitfall/1019).
//
// Run: bun test tests/ai/voice/call-signal.test.ts

import { afterEach, expect, test } from "bun:test";
import { holdNativeCall, nativeCallHeld, releasesOnUnmount, resetNativeCall } from "../../../src/ai/voice/call-signal";

afterEach(resetNativeCall);

test("nothing holds the line until a call says it is starting", () => {
  expect(nativeCallHeld()).toBe(false);
  const undo = holdNativeCall();
  expect(nativeCallHeld()).toBe(true);
  undo();
  expect(nativeCallHeld()).toBe(false);
});

test("a call still hanging up and the next one starting do not clear each other", () => {
  const old = holdNativeCall();
  const next = holdNativeCall();
  old();
  old();
  expect(nativeCallHeld()).toBe(true);
  next();
  expect(nativeCallHeld()).toBe(false);
});

test("a bar going away releases only after a hold, and never under a call", () => {
  expect(releasesOnUnmount(false)).toBe(false);
  expect(releasesOnUnmount(true)).toBe(true);
  const undo = holdNativeCall();
  expect(releasesOnUnmount(true)).toBe(false);
  expect(releasesOnUnmount(false)).toBe(false);
  undo();
  expect(releasesOnUnmount(true)).toBe(true);
});
