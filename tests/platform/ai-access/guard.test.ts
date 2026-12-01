// The gate every model call passes (src/platform/ai-access/guard.ts), and that
// the app's credential lookups really ask it (resolveApiKey, transcribe, the
// custom endpoint's tool probe) and show its sentence where a reply would go.

import { afterEach, expect, test } from "bun:test";
import { failedReplyText, providerFailureName } from "../../../src/ai/provider-failure";
import { probeToolCalls } from "../../../src/ai/custom-provider";
import { createAppModels } from "../../../src/ai/durable-models";
import { resolveApiKey } from "../../../src/ai/providers";
import { transcribe } from "../../../src/ai/voice/stt";
import { setLocale } from "../../../src/i18n/locale";
import { NEVER_CHECKED, type AiAccessState } from "../../../src/platform/ai-access/decide";
import { AiDisabledError, createAiAccess } from "../../../src/platform/ai-access/guard";
import { aiAccess, aiDisabledReply } from "../../../src/platform/ai-access/state";
import { turnFailureView } from "../../../src/reading/turn/turn";

function harness(stored: AiAccessState | Error = NEVER_CHECKED) {
  const saved: AiAccessState[] = [];
  let loads = 0;
  const access = createAiAccess({
    load: async () => {
      loads++;
      if (stored instanceof Error) throw stored;
      return stored;
    },
    save: async (s) => {
      saved.push(s);
    },
    now: () => 7,
    message: () => "off",
  });
  return { access, saved, loads: () => loads };
}

test("never checked allows, and the file is read once", async () => {
  const h = harness();
  await h.access.assertEnabled();
  await h.access.assertEnabled();
  expect(h.loads()).toBe(1);
});

test("an unreadable file allows", async () => {
  const h = harness(new Error("io"));
  expect(await h.access.isDisabled()).toBe(false);
});

test("a stored disabled state blocks from the first call, before any check", async () => {
  const h = harness({ disabled: true, checkedAt: 1, userId: "u" });
  const error = await h.access.assertEnabled().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AiDisabledError);
  expect((error as Error).message).toBe("off");
});

test("disabled sticks until an answer says enabled; only changes are written", async () => {
  const h = harness();
  await h.access.record({ kind: "answer", userId: "u", disabled: true });
  expect(await h.access.isDisabled()).toBe(true);
  await h.access.record({ kind: "signed-out" });
  await h.access.record({ kind: "unreachable" });
  expect(await h.access.isDisabled()).toBe(true);
  expect(h.saved).toHaveLength(1);
  await h.access.record({ kind: "answer", userId: "u", disabled: false });
  expect(await h.access.isDisabled()).toBe(false);
  expect(h.saved[h.saved.length - 1]).toEqual({ disabled: false, checkedAt: 7, userId: "u" });
});

afterEach(async () => {
  await aiAccess.record({ kind: "answer", userId: "test", disabled: false });
  setLocale("en");
});

test("the app's credential lookups are turned away while the switch is off", async () => {
  await aiAccess.record({ kind: "answer", userId: "test", disabled: true });
  const sentence = "AI is turned off for this account.";
  await expect(resolveApiKey("anthropic-api")).rejects.toThrow(sentence);
  await expect(resolveApiKey("openai")).rejects.toBeInstanceOf(AiDisabledError);

  let fetched = false;
  const sttFetch = async () => {
    fetched = true;
    return new Response("{}");
  };
  await expect(
    transcribe({ base: "https://stt.test", model: "m", apiKey: "k" }, new Uint8Array(4), sttFetch),
  ).rejects.toThrow(sentence);
  const probe = await probeToolCalls({ baseUrl: "https://llm.test/v1", modelId: "m" }, "k", async () => {
    fetched = true;
    return new Response("{}");
  });
  expect(probe).toEqual({ kind: "failed", detail: sentence });
  expect(fetched).toBe(false);
});

test("the durable model collection wraps the disabled sentence before any request", async () => {
  await aiAccess.record({ kind: "answer", userId: "test", disabled: true });
  const models = createAppModels();
  const model = models.getModel("anthropic-api", "claude-sonnet-4-6")!;
  let fetched = false;
  const reply = await models.completeSimple(model, {
    messages: [{ role: "user", content: "Hello", timestamp: 1 }],
  }, {
    fetch: Object.assign(async () => {
      fetched = true;
      throw new Error("unexpected request");
    }, { preconnect: () => {} }),
  });
  expect(reply.stopReason).toBe("error");
  expect(reply.errorMessage).toBe("API key auth failed for provider anthropic-api: AI is turned off for this account.");
  expect(fetched).toBe(false);
});

test("the sentence stands in for the reply, in the current language, however it was wrapped", () => {
  const wrapped = "API key auth failed for provider anthropic-api: AI is turned off for this account.";
  expect(providerFailureName(wrapped)).toBe("AiDisabledError");
  expect(failedReplyText(wrapped)).toBe("AI is turned off for this account.");
  expect(turnFailureView("error", wrapped)).toEqual({
    text: "AI is turned off for this account.",
    as: "reply",
    toast: "AI is turned off for this account.",
    retry: false,
  });
  setLocale("zh-CN");
  expect(aiDisabledReply(wrapped)).toBe("此账号的 AI 已关闭。");
  expect(failedReplyText("Connection error.")).toBe("⚠️ Couldn't reach the model. Connection error.");
  expect(providerFailureName("Connection error.")).toBe("OfflineError");
});
