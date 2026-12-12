// The front's one call (docs/companion/136 "前台的上下文与模型"): no tool loop,
// thinking off unless the slot says low, the front model slot or else the
// provider's fast model. The port is what cascade.ts calls; `liveFrontModel` is
// it on the device's default provider, the same for every provider.

import { clampThinkingLevel, normalizeContext, type Api, type Model, type ModelThinkingLevel, type ProviderResponse } from "@earendil-works/pi-ai";
import { providerCallSetup, type CallSetup } from "../../../ai/call-setup";
import { GPT_63_ASTRA, providers, resolveCall, toPiMessages } from "../../../ai/providers";
import type { ProviderId } from "../../../ai/auth/provider-ids";
import { createSpokenReply, SPOKEN_REPLY_INSTRUCTION } from "../../../ai/voice/spoken-reply";
import { loadSettings, type Settings } from "../../../platform/app/settings";
import type { AgentTool } from "../../../legion/durable/contract";
import type { VoiceInputPart } from "../voice-session";
import type { FrontMessage } from "./context";

export type FrontThinking = "off" | "low";

export interface FrontModelRequest {
  system: string;
  messages: FrontMessage[];
  tools: AgentTool[];
  audio?: {
    parts: readonly VoiceInputPart[];
    history: FrontMessage[];
    hasTranscript: boolean;
    onTranscript?(text: string): void;
  };
  signal: AbortSignal;
  /** The request is on the wire. */
  onSent(): void;
  onText(chunk: string): void;
  onToolCall(call: { name: string; args: Record<string, unknown> }): void;
  /** Provider activity. Spoken metadata counts as output for the stall timer. */
  onProgress?(output?: true): void;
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
 * The explicit voice slot comes first. A supported Astra talk model carries
 * over to the front for speech input. Otherwise use the provider's usual
 * fast model before falling back to the talk model.
 */
export function frontModelId(
  slot: string | null | undefined,
  talk: string,
  providerId: ProviderId,
  available: readonly string[],
): string {
  if (slot) return slot;
  if (supportsFrontAudio(providerId, talk) && available.includes(talk)) return talk;
  const fast = FRONT_FAST_MODEL[providerId];
  return fast && available.includes(fast) ? fast : talk;
}

export function supportsFrontAudio(providerId: string, modelId: string): boolean {
  return modelId === GPT_63_ASTRA && (providerId === "openai" || providerId === "openai-api");
}

export function frontRoute(settings: Settings): { providerId: ProviderId; modelId: string } | null {
  if (!settings.defaultProviderId || !settings.defaultModelId) return null;
  const providerId = settings.defaultProviderId as ProviderId;
  const available = providers[providerId]?.getModels().map((model) => model.id);
  if (!available) return null;
  return { providerId, modelId: frontModelId(settings.voiceFrontModelId, settings.defaultModelId, providerId, available) };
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

// pi's context supports text and images. At the Responses payload boundary
// substitute the placeholder for the current utterance, leaving history and
// tools on their normal path.
const SPOKEN_UTTERANCE = "(current spoken utterance)";

function withAudio(payload: unknown, parts: readonly VoiceInputPart[]): unknown {
  if (!payload || typeof payload !== "object" || !("input" in payload) || !Array.isArray(payload.input)) {
    throw new Error("Astra audio requires a Responses input array");
  }
  const last = payload.input[payload.input.length - 1];
  if (last?.role !== "user" || last.content?.length !== 1 || last.content[0]?.text !== SPOKEN_UTTERANCE) {
    throw new Error("Astra audio requires the current user utterance");
  }
  const content = parts.map((part) => "audioWavBase64" in part
    ? { type: "input_audio", audio_url: `data:audio/wav;base64,${part.audioWavBase64}` }
    : { type: "input_text", text: part.text });
  return { ...payload, input: [...payload.input.slice(0, -1), { ...last, content }] };
}

function rejectsAudio(message: string, status: number | undefined): boolean {
  const audioField = /\binput_audio\b|audio[ _-](?:input|modality|format|content)|\baudio_url\b|input\[\d+\]\.content\[\d+\]\.type/i.test(message);
  const formatError = /unsupported|not (?:supported|allowed|accepted)|invalid|unknown|unrecognized/i.test(message);
  return audioField && (formatError || status === 400 || status === 415 || status === 422);
}

/** `sessionId` is the call's own id, the same on every turn of one call. */
export function liveFrontModel(sessionId: string, onAudioRejected?: () => void): FrontModel {
  let audioRejected = false;
  return async (req) => {
    const settings = await loadSettings();
    req.signal.throwIfAborted();
    const route = frontRoute(settings);
    if (!route) throw new Error("no default AI provider configured (Settings)");
    const { providerId, modelId } = route;
    const call = await resolveCall(providerId, modelId, []);
    const reasoning = frontReasoning(call.model, settings.voiceFrontThinking);
    let output = false;
    let aborted = false;
    let status: number | undefined;
    let sent = false;

    async function stream(messages: FrontMessage[], audio?: readonly VoiceInputPart[]): Promise<void> {
      req.signal.throwIfAborted();
      // With a text-only clause the model cannot transcribe the whole turn from audio.
      const spoken = audio?.length && audio.every((part) => "audioWavBase64" in part)
        ? createSpokenReply((text) => req.audio?.onTranscript?.(text))
        : undefined;
      const events = call.provider.streamSimple(
        call.model,
        normalizeContext({
          systemPrompt: spoken ? `${req.system}${SPOKEN_REPLY_INSTRUCTION}` : req.system,
          messages: toPiMessages(messages.map((m) => ({ role: m.role === "user" ? "user" : "ai", text: m.text }))),
          tools: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })),
        }),
        {
          apiKey: call.apiKey,
          signal: req.signal,
          reasoning,
          transport: call.transport,
          maxRetries: 0,
          ...frontCallSetup(providerId, sessionId),
          ...(audio ? {
            onPayload: (payload: unknown) => withAudio(payload, audio),
            onResponse: (response: ProviderResponse) => { status = response.status; },
          } : {}),
        },
      );
      if (!sent) {
        sent = true;
        req.onSent();
      }
      for await (const ev of events) {
        req.signal.throwIfAborted();
        req.onProgress?.(spoken && ev.type === "text_delta" && ev.delta ? true : undefined);
        if (ev.type === "text_delta") {
          output ||= Boolean(ev.delta);
          if (spoken) {
            const chunk = spoken.push(ev.delta);
            if (chunk) req.onText(chunk);
          } else req.onText(ev.delta);
        } else if (ev.type === "toolcall_start" || ev.type === "toolcall_delta" || ev.type === "toolcall_end") {
          output = true;
          if (ev.type === "toolcall_end") req.onToolCall({ name: ev.toolCall.name, args: ev.toolCall.arguments });
        } else if (ev.type === "error") {
          aborted = ev.reason === "aborted";
          throw new Error(ev.error.errorMessage || "front call failed");
        }
      }
      if (spoken) {
        req.signal.throwIfAborted();
        const tail = spoken.finish();
        if (tail) req.onText(tail);
      }
    }

    const audio = req.audio;
    if (audio && !audioRejected && supportsFrontAudio(providerId, modelId)) {
      try {
        await stream([...audio.history, { role: "user", text: SPOKEN_UTTERANCE }], audio.parts);
        return;
      } catch (error) {
        if (!req.signal.aborted && !aborted && error instanceof Error && rejectsAudio(error.message, status)) {
          audioRejected = true;
          onAudioRejected?.();
        }
        // A provider error may echo input. Keep it out of the call's logging
        // and retry only before any answer or tool activity.
        if (req.signal.aborted || aborted || output || !audio.hasTranscript) {
          throw new Error("Astra audio request failed");
        }
      }
    }
    if (audio && !audio.hasTranscript) throw new Error("No speech transcript was available");
    await stream(req.messages);
  };
}
