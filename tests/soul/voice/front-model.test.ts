import { expect, test } from "bun:test";
import { getSupportedThinkingLevels, type Api, type Model } from "@earendil-works/pi-ai";
import { PROVIDER_IDS, providers } from "../../../src/ai/providers";
import type { ProviderId } from "../../../src/ai/auth/provider-ids";
import { FRONT_FAST_MODEL, frontCallSetup, frontModelId, frontReasoning } from "../../../src/soul/voice/front/model";

function modelOf(providerId: ProviderId, id: string): Model<Api> | undefined {
  return providers[providerId].getModels().find((m) => m.id === id) as Model<Api> | undefined;
}

test("the fast models the voice front defaults to", () => {
  expect(FRONT_FAST_MODEL.openai).toBe("gpt-6-luna");
  expect(FRONT_FAST_MODEL["anthropic-api"]).toBe("claude-haiku-5-5");
  expect(FRONT_FAST_MODEL["openai-api"]).toBe("gpt-6-luna");
  expect(FRONT_FAST_MODEL.google).toBe("gemini-flash-lite-latest");
});

test("every fast model is one pi lists for its provider", () => {
  for (const [providerId, id] of Object.entries(FRONT_FAST_MODEL) as [ProviderId, string][]) {
    expect(PROVIDER_IDS).toContain(providerId);
    expect(modelOf(providerId, id)?.id, `${providerId}/${id}`).toBe(id);
  }
});

test("every fast model turns thinking off, except Google's, which runs at its lowest level", () => {
  for (const [providerId, id] of Object.entries(FRONT_FAST_MODEL) as [ProviderId, string][]) {
    const model = modelOf(providerId, id)!;
    if (providerId === "google") continue;
    expect(getSupportedThinkingLevels(model), `${providerId}/${id}`).toContain("off");
    expect(frontReasoning(model, "off"), `${providerId}/${id}`).toBeUndefined();
  }
  expect(frontReasoning(modelOf("google", "gemini-flash-lite-latest")!, "off")).toBe("minimal");
});

test("front model: the user's choice, else the provider's fast model, else the talk model", () => {
  const listed = ["gpt-6.1-sol", "gpt-6-luna"];
  expect(frontModelId("gpt-6-sol", "gpt-6.1-sol", "openai", listed)).toBe("gpt-6-sol");
  expect(frontModelId(null, "gpt-6.1-sol", "openai", listed)).toBe("gpt-6-luna");
  expect(frontModelId(undefined, "gpt-6.1-sol", "openai", listed)).toBe("gpt-6-luna");
  // The provider no longer lists its fast model.
  expect(frontModelId(null, "gpt-6.1-sol", "openai", ["gpt-6.1-sol"])).toBe("gpt-6.1-sol");
  // No fast model for the provider.
  expect(frontModelId(null, "my-model", "custom", ["my-model"])).toBe("my-model");
});

test("the front's call carries the call id as pi's session, and OpenCode's header", () => {
  expect(frontCallSetup("openai", "call-1")).toEqual({ sessionId: "call-1" });
  expect(frontCallSetup("anthropic-api", "call-1")).toEqual({ sessionId: "call-1" });
  expect(frontCallSetup("opencode", "call-1")).toEqual({
    headers: { "x-opencode-session": "call-1" },
    sessionId: "call-1",
  });
});
