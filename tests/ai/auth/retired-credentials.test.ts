// What older builds left in credentials.json is deleted once and nothing else in
// the file moves: the MiMo key (`voiceTts`), the desktop cloud STT key (`voiceStt`),
// and the Claude subscription sign-in's tokens (`anthropic`). Run: bash scripts/t.sh tests/ai/auth/retired-credentials.test.ts
//
// Every key-shaped string below is fake.

import { beforeEach, expect, test } from "bun:test";
import { dropRetiredCredentials } from "../../../src/ai/auth/credentials";
import { listProviders, signedInProvider } from "../../../src/ai/providers";
import { installAppData, type FakeDisk } from "../../support/appdata-fake";

const FILE = "credentials.json";
const CLAUDE = { type: "oauth", access: "sk-ant-oat-not-real", refresh: "sk-ant-ort-not-real", expires: 1 };
const DEEPSEEK = { type: "apiKey", key: "dk-not-real" };
const STT = { type: "apiKey", key: "stt-key-not-real" };

let disk: FakeDisk;

beforeEach(() => {
  disk = installAppData();
});

function stored(): Record<string, unknown> {
  return JSON.parse(disk.files.get(FILE) ?? "{}");
}

test("the retired MiMo and cloud STT keys are deleted and a live provider key stays", async () => {
  disk.files.set(
    FILE,
    JSON.stringify({ voiceTts: { type: "apiKey", key: "tts-key-not-real" }, voiceStt: STT, deepseek: DEEPSEEK }),
  );
  await dropRetiredCredentials();
  expect(stored()).toEqual({ deepseek: DEEPSEEK });
});

test("the Claude sign-in's tokens and retired voice keys are deleted while live providers stay", async () => {
  disk.files.set(FILE, JSON.stringify({ anthropic: CLAUDE, voiceStt: STT, deepseek: DEEPSEEK }));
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

test("with nothing retired the file is not written", async () => {
  const before = JSON.stringify({ deepseek: DEEPSEEK });
  disk.files.set(FILE, before);
  await dropRetiredCredentials();
  expect(disk.files.get(FILE)).toBe(before);
  expect(disk.writes).toEqual([]);
});
