// The front's one call (docs/companion/136 "前台的上下文与模型"): no tool loop,
// thinking off unless the slot says low, the front model slot or else the
// provider's fast model. The port is what cascade.ts calls; `liveFrontModel` is
// it on the device's default provider, the same for every provider.

import { clampThinkingLevel, normalizeContext, type Api, type Model, type ModelThinkingLevel } from "@earendil-works/pi-ai";
import { providerCallSetup, type CallSetup } from "../../../ai/call-setup";
import { providers, resolveCall, toPiMessages } from "../../../ai/providers";
import type { ProviderId } from "../../../ai/auth/provider-ids";
import { loadSettings } from "../../../platform/app/settings";
import type { AgentTool } from "../../../legion/durable/contract";
import type { FrontMessage } from "./context";

export type FrontThinking = "off" | "low";

export interface FrontModelRequest {
  system: string;
  messages: FrontMessage[];
  tools: AgentTool[];
  signal: AbortSignal;
  /** The request is on the wire. */
  onSent(): void;
  onText(chunk: string): void;
  onToolCall(call: { name: string; args: Record<string, unknown> }): void;
  /** Any event from the provider, said or not: thinking, a tool call's arguments as they stream. */
  onProgress?(): void;
}

/** Resolves when the reply is complete; rejects when it failed. */
export type FrontModel = (req: FrontModelRequest) => Promise<void>;

/**
 * Each provider's model for the front when the slot is empty: its smallest one
 * that can turn thinking off, as pi's model table says. The talk model is often
 * one that cannot, and thinking costs the front seconds before the first word.
 * Google's Flash-Lite alias cannot turn it off either and runs at its lowest
 * level. A provider missing here (a host of many vendors' models with no
 * obvious pick, or none that turns thinking off) keeps the talk model.
 */
export const FRONT_FAST_MODEL: Partial<Record<ProviderId, string>> = {
  openai: "gpt-6-luna",
  "anthropic-api": "claude-haiku-5-5",
  "openai-api": "gpt-6-luna",
  google: "gemini-flash-lite-latest",
  deepseek: "deepseek-flash",
  opencode: "claude-haiku-5-5",
  "opencode-go": "claude-haiku-5-5",
  openrouter: "openai/gpt-6-luna",
  "vercel-ai-gateway": "openai/gpt-6-luna",
  "qwen-token-plan": "qwen3.6-flash",
  "qwen-token-plan-cn": "qwen3.6-flash",
  moonshotai: "kimi-k2.6",
  "moonshotai-cn": "kimi-k2.6",
  zai: "glm-4.7",
  "zai-coding-cn": "glm-4.6v",
  groq: "qwen/qwen3.8-27b",
  "ant-ling": "Ling-2.6-flash",
  xiaomi: "mimo-v2.6-flash",
  "xiaomi-token-plan-ams": "mimo-v2.6-flash",
  "xiaomi-token-plan-cn": "mimo-v2.6-flash",
  "xiaomi-token-plan-sgp": "mimo-v2.6-flash",
  cerebras: "qwen-3.8-27b",
  minimax: "MiniMax-M3",
  "minimax-cn": "MiniMax-M3",
  xai: "grok-4.3",
};

/**
 * The model the front runs on: its own slot when the user chose one, else the
 * provider's fast model when the provider still lists it, else the talk model.
 */
export function frontModelId(
  slot: string | null | undefined,
  talk: string,
  providerId: ProviderId,
  available: readonly string[],
): string {
  if (slot) return slot;
  const fast = FRONT_FAST_MODEL[providerId];
  return fast && available.includes(fast) ? fast : talk;
}

/**
 * What the front's call carries beyond the prompt: the call's id as pi's
 * sessionId on every provider, the way durable turns pass theirs (pi makes it
 * OpenAI's prompt_cache_key, an Anthropic message thread on api.anthropic.com,
 * the affinity headers where a model's compat asks for them), plus what a
 * provider requires on its own (OpenCode's session header, src/ai/call-setup.ts).
 */
export function frontCallSetup(providerId: ProviderId, sessionId: string): CallSetup {
  return { ...providerCallSetup(providerId, sessionId), sessionId };
}

/**
 * The reasoning level the front asks for. Off, or low when the slot says so; a
 * model that cannot turn thinking off gets its lowest level. Undefined means
 * none is passed.
 */
export function frontReasoning(model: Model<Api>, setting: FrontThinking): Exclude<ModelThinkingLevel, "off"> | undefined {
  if (!model.reasoning) return undefined;
  const level = clampThinkingLevel(model, setting);
  return level === "off" ? undefined : level;
}

/** `sessionId` is the call's own id, the same on every turn of one call. */
export function liveFrontModel(sessionId: string): FrontModel {
  return async (req) => {
    const s = await loadSettings();
    if (!s.defaultProviderId || !s.defaultModelId) throw new Error("no default AI provider configured (Settings)");
    const providerId = s.defaultProviderId as ProviderId;
    const available = providers[providerId].getModels().map((m) => m.id);
    const modelId = frontModelId(s.voiceFrontModelId, s.defaultModelId, providerId, available);
    const call = await resolveCall(providerId, modelId, []);
    const reasoning = frontReasoning(call.model, s.voiceFrontThinking);
    const stream = providers[providerId].streamSimple(
      call.model,
      normalizeContext({
        systemPrompt: req.system,
        messages: toPiMessages(req.messages.map((m) => ({ role: m.role === "user" ? "user" : "ai", text: m.text }))),
        tools: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })),
      }),
      {
        apiKey: call.apiKey,
        signal: req.signal,
        reasoning,
        transport: call.transport,
        maxRetries: 0,
        ...frontCallSetup(providerId, sessionId),
      },
    );
    req.onSent();
    for await (const ev of stream) {
      req.onProgress?.();
      if (ev.type === "text_delta") req.onText(ev.delta);
      else if (ev.type === "toolcall_end") req.onToolCall({ name: ev.toolCall.name, args: ev.toolCall.arguments });
      else if (ev.type === "error") throw new Error(ev.error.errorMessage || "front call failed");
    }
  };
}
