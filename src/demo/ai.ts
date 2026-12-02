// The demo's model (docs/platform/726): every provider streams from one pi-ai
// faux, which answers from the scenario's replies.json at a real model's pace.
// A turn's tool steps are real tool calls, so the app runs its tools (read_pages
// and the rest) on the seeded books exactly as it would for a live model.
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, getCurrentTools, type TranscriptContext } from "@earendil-works/pi-ai";
import { providers } from "../ai/providers";
import { replyStep, type ScenarioReplies } from "./scenario";

interface Message {
  role: string;
  content: unknown;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c: { text?: string }) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}

/** The reader's last message, and how many model steps the turn has taken since. */
export function turnPosition(messages: readonly Message[]): { userText: string; step: number } {
  let last = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      last = i;
      break;
    }
  }
  const step = messages.slice(last + 1).filter((m) => m.role === "assistant").length;
  return { userText: last >= 0 ? textOf(messages[last].content) : "", step };
}

// The voice call answers from its own script (voice.ts) while a call is up.
let voiceAnswer: ((userText: string) => string | null) | null = null;
export function setVoiceAnswer(answer: typeof voiceAnswer): void {
  voiceAnswer = answer;
}

export function installDemoAi(replies: ScenarioReplies): void {
  const faux = fauxProvider({
    tokensPerSecond: replies.tokensPerSecond,
    tokenSize: { min: 1, max: 3 },
    models: [{ id: "demo-model", contextWindow: 200_000, maxTokens: 8192 }],
  });
  const answer = (context: TranscriptContext) => {
    const { userText, step } = turnPosition(context.messages ?? []);
    const voiceFront = getCurrentTools(context.messages).some((tool) => tool.name === "read_out");
    const spoken = step === 0 && voiceFront ? voiceAnswer?.(userText) : null;
    if (spoken) return fauxAssistantMessage(fauxText(spoken));
    const next = replyStep(replies, userText, step);
    return typeof next === "string"
      ? fauxAssistantMessage(fauxText(next))
      : fauxAssistantMessage(fauxToolCall(next.tool, next.args as never), { stopReason: "toolUse" });
  };
  // The faux spends one queued response per call; keep the queue topped up.
  const topUp = () => {
    if (faux.getPendingResponseCount() < 20) faux.appendResponses(Array.from({ length: 100 }, () => answer));
  };
  for (const provider of Object.values(providers) as unknown as Record<string, unknown>[]) {
    provider.stream = (model: never, context: never, options: never) => (
      topUp(), faux.provider.stream(model, context, options)
    );
    provider.streamSimple = (model: never, context: never, options: never) => (
      topUp(), faux.provider.streamSimple(model, context, options)
    );
  }
}
