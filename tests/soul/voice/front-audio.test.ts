import { expect, mock, spyOn, test } from "bun:test";
import * as settings from "../../../src/platform/app/settings";
import * as access from "../../../src/platform/ai-access/state";
import * as auth from "../../../src/ai/auth/openai-oauth";
import * as credentials from "../../../src/ai/auth/credentials";
import { getModels, GPT_63_ASTRA, providers } from "../../../src/ai/providers";
import {
  frontModelId,
  liveFrontModel,
  supportsFrontAudio,
  type FrontModelRequest,
} from "../../../src/soul/voice/front/model";

const WAV = "UklGRmZha2U=";
const AUDIO = { type: "input_audio", audio_url: `data:audio/wav;base64,${WAV}` };
const SPOKEN_PROMPT = "Start your visible output with exactly one line";
const TOKEN = `x.${btoa(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct" } }))}.y`;
const turn = (signal = new AbortController().signal): FrontModelRequest => ({
  system: "The reader is on page 3.",
  messages: [{ role: "user", text: "Earlier question" }, { role: "user", text: "ASR for both clauses" }],
  audio: {
    parts: [{ text: "First clause" }, { audioWavBase64: WAV }],
    history: [{ role: "user", text: "Earlier question" }],
    hasTranscript: true,
  },
  tools: [],
  signal,
  onSent: () => {},
  onText: () => {},
  onToolCall: () => {},
});

function sse(...events: unknown[]): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

function done(): Response {
  return sse({ type: "response.completed", response: { id: "r1", status: "completed" } });
}

function failure(status: number, message: string): Response {
  return Response.json({ error: { message, type: "invalid_request_error" } }, { status });
}

function speechReply(...chunks: string[]): Response {
  return sse(
    { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "m1", role: "assistant", content: [] } },
    ...chunks.map((delta) => ({ type: "response.output_text.delta", output_index: 0, content_index: 0, delta })),
    { type: "response.completed", response: { id: "r1", status: "completed" } },
  );
}

function audioOnlyTurn(): FrontModelRequest {
  const request = turn();
  request.audio!.parts = [{ audioWavBase64: WAV }];
  return request;
}

function network(
  provider: "openai" | "openai-api",
  replies: (() => Response)[],
  slot: string | null = null,
) {
  spyOn(settings, "loadSettings").mockResolvedValue({
    ...settings.DEFAULT_SETTINGS,
    defaultProviderId: provider,
    defaultModelId: GPT_63_ASTRA,
    voiceFrontModelId: slot,
  });
  spyOn(access, "assertAiEnabled").mockResolvedValue();
  spyOn(auth, "getValidOpenAIAuth").mockResolvedValue(TOKEN);
  spyOn(credentials, "loadCredentials").mockResolvedValue({ "openai-api": { type: "apiKey", key: "test-key" } });
  const requests: { url: string; body: { model: string; input: { role: string; content: unknown }[] } }[] = [];
  spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const bytes = new Uint8Array(await request.arrayBuffer());
    const raw = request.headers.get("content-encoding") === "zstd" ? Bun.zstdDecompressSync(bytes) : bytes;
    requests.push({ url: request.url, body: JSON.parse(new TextDecoder().decode(raw)) });
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected additional model request");
    return reply();
  }) as typeof fetch);
  return requests;
}

test("Astra 6.3 is selectable on the two OpenAI routes, with each route's Responses API", () => {
  for (const provider of ["openai", "openai-api"] as const) {
    const catalog = getModels(provider);
    expect(catalog.filter(({ id }) => id === GPT_63_ASTRA)).toHaveLength(1);
    const model = providers[provider].getModels().find(({ id }) => id === GPT_63_ASTRA);
    expect(model?.api).toBe(provider === "openai" ? "openai-codex-responses" : "openai-responses");
    const ids = catalog.map(({ id }) => id);
    expect(frontModelId(null, GPT_63_ASTRA, provider, ids)).toBe(GPT_63_ASTRA);
    expect(frontModelId("gpt-6-luna", GPT_63_ASTRA, provider, ids)).toBe("gpt-6-luna");
    expect(frontModelId(GPT_63_ASTRA, "gpt-6-luna", provider, ids)).toBe(GPT_63_ASTRA);
    expect(supportsFrontAudio(provider, `${GPT_63_ASTRA}-healthcare`)).toBe(false);
  }
  expect(supportsFrontAudio("openrouter", GPT_63_ASTRA)).toBe(false);
});

test.each([
  ["openai", "https://chatgpt.com/backend-api/codex/responses"],
  ["openai-api", "https://api.openai.com/v1/responses"],
] as const)("the %s SDK sends the recorded clauses in the newest user input", async (provider, url) => {
  const requests = network(provider, [done]);
  await liveFrontModel("call")(turn());
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toBe(url);
  expect(requests[0]?.body.model).toBe(GPT_63_ASTRA);
  const users = requests[0]?.body.input.filter(({ role }) => role === "user");
  expect(users?.map(({ content }) => content)).toEqual([
    [{ type: "input_text", text: "Earlier question" }],
    [{ type: "input_text", text: "First clause" }, AUDIO],
  ]);
  expect(JSON.stringify(requests[0])).not.toContain("ASR for both clauses");
  expect(JSON.stringify(requests[0])).not.toContain(SPOKEN_PROMPT);
});

test.each(["openai", "openai-api"] as const)("%s returns correction metadata and a clean streamed response in one request", async (provider) => {
  const requests = network(provider, [() => speechReply("<he", "ard>保留 palabras", "</heard>\r", "\n好的。")]);
  const request = audioOnlyTurn();
  const correction = mock((_text: string) => {});
  const reply = mock((_text: string) => {});
  request.audio!.onTranscript = correction;
  request.onText = reply;

  await liveFrontModel("call")(request);

  expect(requests).toHaveLength(1);
  expect(JSON.stringify(requests[0])).toContain(SPOKEN_PROMPT);
  expect(correction.mock.calls).toEqual([["保留 palabras"]]);
  expect(reply.mock.calls).toEqual([["好的。"]]);
});

test("retrying a full audio rejection uses the ASR and ordinary reply handling", async () => {
  const requests = network("openai", [() => failure(400, "input_audio is not supported"), () => speechReply("<heard>literal</heard>")]);
  const request = audioOnlyTurn();
  const correction = mock((_text: string) => {});
  const reply = mock((_text: string) => {});
  request.audio!.onTranscript = correction;
  request.onText = reply;

  await liveFrontModel("call")(request);

  expect(requests.map((item) => JSON.stringify(item).includes(SPOKEN_PROMPT))).toEqual([true, false]);
  expect(JSON.stringify(requests[1])).toContain("ASR for both clauses");
  expect(correction).not.toHaveBeenCalled();
  expect(reply.mock.calls).toEqual([["<heard>literal</heard>"]]);
});

test("an explicit voice override keeps native audio off even while Astra is the chat default", async () => {
  const requests = network("openai", [done], "gpt-6-luna");
  await liveFrontModel("call")(turn());
  expect(requests).toHaveLength(1);
  expect(requests[0]?.body.model).toBe("gpt-6-luna");
  expect(JSON.stringify(requests[0])).not.toContain(WAV);
});

test("an audio rejection retries the ASR once and downgrades the rest of that call", async () => {
  const requests = network("openai", [() => failure(400, "input_audio is not supported"), done, done, done]);
  const rejected = mock(() => {});
  const model = liveFrontModel("call", rejected);
  await model(turn());
  await model(turn());
  await liveFrontModel("new call")(turn());
  expect(requests.map((request) => JSON.stringify(request).includes(WAV))).toEqual([true, false, false, true]);
  expect(requests.slice(1, 3).every((request) => JSON.stringify(request).includes("ASR for both clauses"))).toBe(true);
  expect(rejected).toHaveBeenCalledTimes(1);
});

test("a temporary failure retries text for one turn and keeps audio enabled for the next", async () => {
  const requests = network("openai", [() => failure(503, "service unavailable"), done, done]);
  const model = liveFrontModel("call");
  await model(turn());
  await model(turn());
  expect(requests.map((request) => JSON.stringify(request).includes(WAV))).toEqual([true, false, true]);
});

test("cancelling the active audio request does not start a text retry", async () => {
  const controller = new AbortController();
  const requests = network("openai", [() => {
    controller.abort();
    return failure(400, "input_audio is not supported");
  }]);
  await expect(liveFrontModel("call")(turn(controller.signal))).rejects.toThrow("Astra audio request failed");
  expect(requests).toHaveLength(1);
});

test("an audio failure does not retry a transcript that would omit a clause", async () => {
  const requests = network("openai", [() => failure(503, "service unavailable")]);
  const request = turn();
  if (!request.audio) throw new Error("missing test audio");
  request.audio.hasTranscript = false;
  await expect(liveFrontModel("call")(request)).rejects.toThrow("Astra audio request failed");
  expect(requests).toHaveLength(1);
});

test.each([
  [
    { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "m1", role: "assistant", content: [] } },
    { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "Answer" },
  ],
  [
    { type: "response.output_item.added", output_index: 0, item: { type: "function_call", id: "f1", call_id: "call_1", name: "delegate", arguments: "" } },
  ],
])("text or tool activity stops text replay after an audio failure", async (...someOutput) => {
  const requests = network("openai", [() => sse(
    ...someOutput,
    { type: "error", code: "server_error", message: `echoed ${WAV}` },
  )]);
  const thrown = await liveFrontModel("call")(turn()).catch((error: unknown) => error);
  expect(thrown).toBeInstanceOf(Error);
  expect(String(thrown)).toBe("Error: Astra audio request failed");
  expect(requests).toHaveLength(1);
});
