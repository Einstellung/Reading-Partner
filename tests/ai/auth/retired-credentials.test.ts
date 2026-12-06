// What older builds left in credentials.json is deleted once and nothing else in
// the file moves: the MiMo key saved before 2026-10-18 and the Claude
// subscription sign-in's tokens. Until it is deleted it counts for nothing.
// Run: bash scripts/t.sh tests/ai/auth/retired-credentials.test.ts
//
// Every key-shaped string below is fake.

import { beforeEach, expect, test } from "bun:test";
import { dropRetiredCredentials } from "../../../src/ai/auth/credentials";
import { listProviders, signedInProvider } from "../../../src/ai/providers";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";

const FILE = "credentials.json";
const CLAUDE = { type: "oauth", access: "sk-ant-oat-not-real", refresh: "sk-ant-ort-not-real", expires: 1 };
const STT = { type: "apiKey", key: "stt-key-not-real" };

let disk: FakeDisk;

beforeEach(() => {
  disk = installAppData();
});

function stored(): Record<string, unknown> {
  return JSON.parse(disk.files.get(FILE) ?? "{}");
}

test("the retired MiMo key is deleted and the other device key stays", async () => {
  disk.files.set(FILE, JSON.stringify({ voiceTts: { type: "apiKey", key: "tts-key-not-real" }, voiceStt: STT }));
  await dropRetiredCredentials();
  expect(stored()).toEqual({ voiceStt: STT });
});

test("the Claude sign-in's tokens are deleted and the device key stays", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE, voiceStt: STT }));
  await dropRetiredCredentials();
  expect(stored()).toEqual({ voiceStt: STT });
  expect(disk.files.get(FILE)).not.toContain("sk-ant-o");
});

test("a connected provider beside the leftover token stays connected", async () => {
  const deepseek = { type: "apiKey", key: "dk-not-real" };
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE, deepseek }));
  expect(await signedInProvider()).toBe("deepseek");
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek });
});

test("before it is deleted the Claude token connects nothing", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE }));
  expect(await signedInProvider()).toBeNull();
  expect((await listProviders()).filter((p) => p.configured)).toEqual([]);
});

test("with nothing retired the file is not written", async () => {
  const before = JSON.stringify({ voiceStt: STT });
  disk.files.set(FILE, before);
  await dropRetiredCredentials();
  expect(disk.files.get(FILE)).toBe(before);
  expect(disk.writes).toEqual([]);
});
