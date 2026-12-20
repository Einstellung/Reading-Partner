// What older builds left in credentials.json is deleted once and nothing else in
// the file moves: the MiMo key saved before 2026-10-18, the voiceStt key saved
// before 2026-12-06, and the Claude subscription sign-in's tokens. Until it is
// deleted it counts for nothing.
// Run: bash scripts/t.sh tests/ai/auth/retired-credentials.test.ts
//
// Every key-shaped string below is fake.

import { beforeEach, expect, test } from "bun:test";
import { dropRetiredCredentials } from "../../../src/ai/auth/credentials";
import { listProviders, signedInProvider } from "../../../src/ai/providers";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";

const FILE = "credentials.json";
const CLAUDE = { type: "oauth", access: "sk-ant-oat-not-real", refresh: "sk-ant-ort-not-real", expires: 1 };
const ANTHROPIC_KEY = { type: "apiKey", key: "sk-ant-api03-not-real" };
const STT = { type: "apiKey", key: "stt-key-not-real" };
const DEEPSEEK = { type: "apiKey", key: "dk-not-real" };

let disk: FakeDisk;

beforeEach(() => {
  disk = installAppData();
});

function stored(): Record<string, unknown> {
  return JSON.parse(disk.files.get(FILE) ?? "{}");
}

test("the retired MiMo and voiceStt keys are deleted while active provider stays", async () => {
  disk.files.set(
    FILE,
    JSON.stringify({
      voiceTts: { type: "apiKey", key: "tts-key-not-real" },
      voiceStt: STT,
      deepseek: DEEPSEEK,
    }),
  );
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek: DEEPSEEK });
});

test("the Claude sign-in's tokens are deleted and active provider stays", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE, deepseek: DEEPSEEK }));
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek: DEEPSEEK });
  expect(disk.files.get(FILE)).not.toContain("sk-ant-o");
});

test("a connected provider beside the leftover token stays connected", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE, deepseek: DEEPSEEK }));
  expect(await signedInProvider()).toBe("deepseek");
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek: DEEPSEEK });
});

test("before it is deleted the Claude token connects nothing", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE }));
  expect(await signedInProvider()).toBeNull();
  expect((await listProviders()).filter((p) => p.configured)).toEqual([]);
});

test("the retired Anthropic Console key connects nothing and is deleted while active provider stays", async () => {
  disk.files.set(FILE, JSON.stringify({ "anthropic-api": ANTHROPIC_KEY }));
  expect(await signedInProvider()).toBeNull();
  expect((await listProviders()).filter((p) => p.configured)).toEqual([]);

  disk.files.set(FILE, JSON.stringify({ "anthropic-api": ANTHROPIC_KEY, deepseek: DEEPSEEK }));
  expect(await signedInProvider()).toBe("deepseek");
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek: DEEPSEEK });
  expect(disk.files.get(FILE)).not.toContain("sk-ant-api03");
});

test("with nothing retired the file is not written", async () => {
  const before = JSON.stringify({ deepseek: DEEPSEEK });
  disk.files.set(FILE, before);
  await dropRetiredCredentials();
  expect(disk.files.get(FILE)).toBe(before);
  expect(disk.writes).toEqual([]);
});
