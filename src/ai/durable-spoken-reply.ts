import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  Model,
  StreamOptions,
  TextContent,
} from "@earendil-works/pi-ai";
import { lazyStream } from "@earendil-works/pi-ai/api/lazy";
import { GPT_63_ASTRA } from "./providers";
import { createSpokenReply } from "../voice/spoken-reply";

export function isAstraAudioModel(model: Model<Api>): boolean {
  return model.id === GPT_63_ASTRA && (
    (model.provider === "openai-codex" && model.api === "openai-codex-responses") ||
    (model.provider === "openai-api" && model.api === "openai-responses")
  );
}

// Only the hook that put native audio in the final payload can opt in. Keep
// the callback outside the request body and scoped to this stream's payload.
const corrections = new WeakMap<object, (text: string) => void>();

export function registerSpokenReply(payload: object, correct: (text: string) => void): void {
  corrections.set(payload, correct);
}

function spokenReply(
  correct: (text: string) => void,
  signal: AbortSignal | undefined,
): (event: AssistantMessageEvent) => AssistantMessageEvent {
  let parser = createSpokenReply(() => {});
  const blocks = new Map<number, { raw: string; clean: string }>();

  function partial(message: AssistantMessage): AssistantMessage {
    return {
      ...message,
      // pi-ai shares a mutable partial across events, so it may already
      // include text from later events. Only expose text processed here.
      content: message.content.map((part, index) =>
        part.type === "text" ? { ...part, text: blocks.get(index)?.clean ?? "" } : part),
    };
  }

  function final(message: AssistantMessage, onCorrection: (text: string) => void): AssistantMessage {
    const reply = createSpokenReply(onCorrection);
    const content: AssistantMessage["content"] = [];
    let last: TextContent | undefined;
    for (const part of message.content) {
      if (part.type === "text") {
        last = { ...part, text: reply.push(part.text) };
        content.push(last);
      } else {
        content.push(part);
      }
    }
    const tail = reply.finish();
    if (last) last.text += tail;
    return { ...message, content: content.filter((part) => part.type !== "text" || part.text !== "") };
  }

  return (event) => {
    if (event.type === "done") {
      const message = final(event.message, (text) => {
        if (!signal?.aborted) correct(text);
      });
      return { ...event, message };
    }
    if (event.type === "error") return { ...event, error: final(event.error, () => {}) };
    if (event.type === "text_delta" || event.type === "text_end") {
      const index = event.contentIndex;
      const block = blocks.get(index) ?? { raw: "", clean: "" };
      blocks.set(index, block);
      if (event.type === "text_delta") {
        const delta = parser.push(event.delta);
        block.raw += event.delta;
        block.clean += delta;
        return { ...event, delta, partial: partial(event.partial) };
      }
      // Responses may replace or supply text in the completed item itself.
      if (event.content !== block.raw) {
        block.raw = event.content;
        parser = createSpokenReply(() => {});
        for (const [, item] of [...blocks].sort(([a], [b]) => a - b)) {
          item.clean = parser.push(item.raw);
        }
      }
      return { ...event, content: block.clean, partial: partial(event.partial) };
    }
    return { ...event, partial: partial(event.partial) };
  };
}

export function streamWithSpokenReply<O extends StreamOptions>(
  model: Model<Api>,
  options: O,
  send: (options: O) => AssistantMessageEventStream,
): AssistantMessageEventStream {
  const onPayload = options.onPayload;
  if (!onPayload) return send(options);
  let filter: ((event: AssistantMessageEvent) => AssistantMessageEvent) | undefined;
  return lazyStream(model, async () => {
    const upstream = send({
      ...options,
      onPayload: async (payload, target) => {
        const replaced = await onPayload(payload, target);
        const body = replaced ?? payload;
        const correction = body && typeof body === "object" ? corrections.get(body) : undefined;
        if (correction) filter = spokenReply(correction, options.signal);
        return replaced;
      },
    });
    return (async function* () {
      for await (const event of upstream) yield filter ? filter(event) : event;
    })();
  }, undefined, options.signal);
}
