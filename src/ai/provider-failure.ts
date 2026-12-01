// A name for a model call that failed inside the durable runtime. pi-ai turns
// whatever a provider threw into an assistant message with `stopReason:
// "error"` and only the text survives (probed: a credential lookup that throws
// ends as "API key auth failed for provider anthropic-api: …", a refused connection
// as "Connection error."). Failure logs need offline and not-signed-in apart,
// so the text is mapped back to a stable name in the shape of an error class.

import { aiDisabledReply } from "../platform/ai-access/state";

export type ProviderFailureName = "AiDisabledError" | "NotSignedInError" | "OfflineError" | "ModelCallError";

const NOT_SIGNED_IN =
  /auth failed for provider|is not connected|no api key|invalid x-api-key|authentication_error|unauthorized|\b401\b/i;

const OFFLINE =
  /connection error|fetch failed|load failed|networkerror|network connection was lost|internet connection appears to be offline|econnrefused|econnreset|enotfound|eai_again|could not connect/i;

export function providerFailureName(message: string): ProviderFailureName {
  // Before the not-signed-in pattern: the durable runtime wraps the switch's
  // sentence in "auth failed for provider …".
  if (aiDisabledReply(message)) return "AiDisabledError";
  if (NOT_SIGNED_IN.test(message)) return "NotSignedInError";
  if (OFFLINE.test(message)) return "OfflineError";
  return "ModelCallError";
}

/**
 * What a row says in place of a reply that failed: the AI switch's own sentence
 * when that is why (platform/ai-access), else that the model could not be
 * reached, and the failure's text.
 */
export function failedReplyText(message: string): string {
  return aiDisabledReply(message) ?? `⚠️ Couldn't reach the model. ${message}`;
}

/**
 * A failed call's text as the reader can act on it. `model-rejected`: the
 * provider refuses the model asked for, as the ChatGPT Codex backend does with
 * a catalog model the account may not use ("The 'gpt-5.5' model is not
 * supported when using Codex with a ChatGPT account."); `model` is the id when
 * the text names it, `chatgpt` whether it names a ChatGPT account. `provider`:
 * any other error, with the provider's own words unwrapped from its JSON body.
 */
export type ModelCallFailure =
  | { kind: "model-rejected"; model: string | null; chatgpt: boolean }
  | { kind: "not-signed-in" }
  | { kind: "offline" }
  | { kind: "provider"; detail: string };

const MODEL_REJECTED = [
  /\bthe ['"`]([^'"`]+)['"`] model is not supported\b/i,
  /\bmodel ['"`]([^'"`]+)['"`] (?:is not supported|does not exist|is not available|not found)\b/i,
  /\bmodel_not_found\b/i,
  /\bunsupported model\b/i,
];

/** The provider's own words when the text is a JSON error body ({"detail": …}, {"error": {"message": …}}); else the text. */
export function providerDetail(message: string): string {
  const text = message.trim();
  const start = text.indexOf("{");
  if (start < 0) return text;
  try {
    const body = JSON.parse(text.slice(start)) as Record<string, unknown>;
    const error = body.error;
    const nested = error && typeof error === "object" ? (error as { message?: unknown }).message : undefined;
    const said = [body.detail, body.message, error, nested].find((x): x is string => typeof x === "string" && x.trim() !== "");
    return said ? said.trim() : text;
  } catch {
    return text;
  }
}

export function modelCallFailure(message: string): ModelCallFailure {
  const detail = providerDetail(message);
  for (const pattern of MODEL_REJECTED) {
    const m = pattern.exec(detail) ?? pattern.exec(message);
    if (m) return { kind: "model-rejected", model: m[1] ?? null, chatgpt: /chatgpt account/i.test(detail) };
  }
  const name = providerFailureName(message);
  if (name === "NotSignedInError") return { kind: "not-signed-in" };
  if (name === "OfflineError") return { kind: "offline" };
  return { kind: "provider", detail };
}

// The HTTP status a failed call's text states, when it states one: pi and the
// provider SDKs put it at the front ("429 {...}", "529 Overloaded") or name it
// ("HTTP 503", "status 500", "status code 429", "(401)"). Only 4xx and 5xx are
// read; any other three digits in the text are not a status. The number is
// all that is kept.
const HTTP_STATUS = [
  /^\s*(?:error:\s*)?([45]\d\d)\b/i,
  /\bhttp\s*([45]\d\d)\b/i,
  /\bstatus(?:\s*code)?\s*[=:]?\s*([45]\d\d)\b/i,
  /\(([45]\d\d)\)/,
];

export function httpStatusFromMessage(message: string): number | null {
  for (const pattern of HTTP_STATUS) {
    const m = pattern.exec(message);
    if (m) return Number(m[1]);
  }
  return null;
}
