// Provider abstraction over pi-ai. OpenAI authenticates via subscription OAuth
// (ChatGPT Plus/Pro); the access token is injected as StreamOptions.apiKey and
// pi (Codex backend) decodes the account id out of it and sets the
// chatgpt-account-id header. Every other provider takes an API key and uses its
// own pi client (OpenAI Responses, Anthropic Messages, Gemini or another
// compatible API).
//
// The factories are imported one file at a time. pi ships a
// providers/all barrel, but it statically imports the AWS SDK and other
// node-only packages, which then land in the webview bundle. Each of these
// files is lazy underneath: it carries a model table and defers the api
// implementation.

import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { createProvider } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { opencodeProvider } from "@earendil-works/pi-ai/providers/opencode";
import { opencodeGoProvider } from "@earendil-works/pi-ai/providers/opencode-go";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { vercelAIGatewayProvider } from "@earendil-works/pi-ai/providers/vercel-ai-gateway";
import { huggingfaceProvider } from "@earendil-works/pi-ai/providers/huggingface";
import { nvidiaProvider } from "@earendil-works/pi-ai/providers/nvidia";
import { togetherProvider } from "@earendil-works/pi-ai/providers/together";
import { qwenTokenPlanProvider } from "@earendil-works/pi-ai/providers/qwen-token-plan";
import { qwenTokenPlanCnProvider } from "@earendil-works/pi-ai/providers/qwen-token-plan-cn";
import { moonshotaiProvider } from "@earendil-works/pi-ai/providers/moonshotai";
import { moonshotaiCnProvider } from "@earendil-works/pi-ai/providers/moonshotai-cn";
import { zaiProvider } from "@earendil-works/pi-ai/providers/zai";
import { zaiCodingCnProvider } from "@earendil-works/pi-ai/providers/zai-coding-cn";
import { groqProvider } from "@earendil-works/pi-ai/providers/groq";
import { antLingProvider } from "@earendil-works/pi-ai/providers/ant-ling";
import { xiaomiProvider } from "@earendil-works/pi-ai/providers/xiaomi";
import { xiaomiTokenPlanAmsProvider } from "@earendil-works/pi-ai/providers/xiaomi-token-plan-ams";
import { xiaomiTokenPlanCnProvider } from "@earendil-works/pi-ai/providers/xiaomi-token-plan-cn";
import { xiaomiTokenPlanSgpProvider } from "@earendil-works/pi-ai/providers/xiaomi-token-plan-sgp";
import { cerebrasProvider } from "@earendil-works/pi-ai/providers/cerebras";
import { fireworksProvider } from "@earendil-works/pi-ai/providers/fireworks";
import { kimiCodingProvider } from "@earendil-works/pi-ai/providers/kimi-coding";
import { minimaxProvider } from "@earendil-works/pi-ai/providers/minimax";
import { minimaxCnProvider } from "@earendil-works/pi-ai/providers/minimax-cn";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { configureCustomProvider, customProvider, type CustomEndpoint } from "./custom-provider";
import type {
	Api,
	AssistantMessage,
	AssistantMessageEventStream,
	CacheRetention,
	Message,
	Model,
	Provider,
	ProviderHeaders,
	ProviderResponse,
	SimpleStreamOptions,
	ThinkingLevel,
	TranscriptContext,
	Transport,
} from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai";
import { assertAiEnabled } from "../platform/ai-access/state";
import { getValidOpenAIAuth } from "./auth/openai-oauth";
import {
	activeProviderId,
	loadCredentials,
	setActiveCredential,
	type CredentialStore,
} from "./auth/credentials";
import { cacheKeySetup, providerCallSetup } from "./call-setup";
import {
	API_KEY_PROVIDER_IDS,
	AUTH_KIND,
	PROVIDER_IDS,
	isApiKeyProvider,
	type ApiKeyProviderId,
	type AuthKind,
	type ProviderId,
} from "./auth/provider-ids";
import { recordModelCall, type ModelCallContext } from "./model-usage";
import type { Settings } from "../platform/app/settings";
import { errMsg } from "../platform/std/errors";

export {
	API_KEY_PROVIDER_IDS,
	AUTH_KIND,
	PROVIDER_IDS,
	isApiKeyProvider,
	type ApiKeyProviderId,
	type AuthKind,
	type ProviderId,
};

export interface ProviderInfo {
	id: ProviderId;
	name: string;
	authKind: AuthKind;
	configured: boolean;
}

export interface ChatMessage {
	role: "user" | "ai";
	text: string;
	// Attached images for a user turn. `data` is raw base64 (no data: prefix),
	// `mediaType` is the MIME type (e.g. "image/png"). Only vision models accept
	// these — streamChat rejects images for a model whose input lacks "image".
	images?: { data: string; mediaType: string }[];
	// More text for a user turn, each entry its own content block after `text`.
	// pi puts Anthropic's cache breakpoint on the last block of the last user
	// turn, so a caller that sends the same `text` again with something added
	// here reads the first call's cache up to the end of `text`; joined into one
	// string, the boundary would not exist and nothing past the system prompt is
	// read (pitfall 663).
	parts?: string[];
}

// pi hands the whole AssistantMessage to both the `done` and the `error` event,
// and it carries everything about the turn that the text does not: `usage`
// (input / output / cacheRead / cacheWrite / totalTokens, plus the cost pi
// computes from the model's price table), `responseId`, `stopReason` and, when
// it failed, `errorMessage`. It reaches callers as the second argument of
// onDone / onError, so a caller that only wants the text is unaffected.
export type StreamOutcome = AssistantMessage;

// The HTTP response head, delivered after the headers are in and before the
// body is read. Its value is the provider's request id and its rate-limit
// headers: the only handle that can be matched against the provider's own
// records when a call goes wrong. Every provider api calls it.
export type ResponseHead = (response: ProviderResponse, model: Model<Api>) => void;

// A model call that failed, carrying pi's AssistantMessage when the failure came
// back from a provider. Callers classify from that message rather than from the
// message text. A failure raised before the request reached a provider (no
// credentials, unknown model, a rejected image) has none.
//
// `terminal` marks the failures that involve no network whatsoever, so no amount
// of repeating can change the answer. It is deliberately narrow: a credential
// lookup can refresh an OAuth token over the network and so is not terminal.
export class ModelCallError extends Error {
	readonly assistant?: StreamOutcome;
	readonly terminal: boolean;
	constructor(message: string, options: { assistant?: StreamOutcome; terminal?: boolean } = {}) {
		super(message);
		this.name = "ModelCallError";
		this.assistant = options.assistant;
		this.terminal = options.terminal ?? false;
	}
}

export interface StreamChatOptions {
	providerId: ProviderId;
	modelId: string;
	// Who is spending this call and what it is about, for the model-call log
	// (src/memory/usage/model-calls.ts). Required: an unlabelled call is missing
	// from the accounting without saying so, the same way an unlabelled turn is
	// missing from the cache telemetry.
	spend: ModelCallContext;
	systemPrompt?: string;
	messages: ChatMessage[];
	signal?: AbortSignal;
	// The conversation this call belongs to. Providers that route and cache per
	// conversation are told which one — as a header, or as pi's own sessionId
	// (src/ai/call-setup.ts) — so it has to be the same value on every call of
	// one conversation and a different one for a call that is not part of any — which is what every caller of this
	// function is today, and each of them says so at its call site. A caller with
	// a real conversation passes that conversation's id. Durable turns do not come
	// through here: pi-durable hands every request its conversation's own id.
	sessionId: string;
	// Extended-thinking effort. undefined = off. Passed to pi-ai's streamSimple,
	// which maps it per provider and ignores it on models without reasoning. We
	// also omit it up front when the target model's metadata says reasoning:false.
	reasoning?: ThinkingLevel;
	// pi's prompt cache setting. Unset is pi's default ("short"): on Anthropic a
	// breakpoint on the system prompt and on the last user block, which writes
	// the whole prompt to the cache at 1.25x the input price. "none" sends no
	// breakpoint, for a call whose prompt no later call starts with.
	cacheRetention?: CacheRetention;
	// A key that stays the same across calls that resend one prompt, where the
	// provider caches by key (call-setup.ts cacheKeySetup); unset: none.
	cacheKey?: string;
	onDelta(text: string): void;
	// Reasoning/thinking deltas, when the model streams them. Kept separate from
	// onDelta so callers never render thinking into the visible reply; prep wires
	// it as a watchdog liveness signal so a long think isn't seen as a stall.
	onThinking?(delta: string): void;
	onResponse?: ResponseHead;
	onDone(fullText: string, assistant?: StreamOutcome): void;
	onError(message: string, assistant?: StreamOutcome): void;
}

export const GPT_63_ASTRA = "gpt-6.3-astra";

// Keep both OpenAI paths selectable until pi includes this model. Inherit the
// Astra metadata for each endpoint so it keeps its own transport and reasoning
// settings. Use pi's entry as soon as the catalog supplies it.
function withAstra63(provider: Provider): Provider {
	const models = provider.getModels();
	if (models.some((model) => model.id === GPT_63_ASTRA)) return provider;
	const previous = models.find((model) => model.id === "gpt-6.2-astra");
	if (!previous) return provider;
	const astra = { ...previous, id: GPT_63_ASTRA, name: "GPT-6.3 Astra" };
	const chatModels = [...models, astra];
	const allModels = [...(provider.getAllModels?.() ?? models), astra];
	return { ...provider, getModels: () => chatModels, getAllModels: () => allModels };
}

// pi 0.99 renamed openai-codex to "OpenAI Codex (legacy)" because its own
// openai provider gained ChatGPT sign-in. This app still signs in through the
// Codex backend, so the settings label stays what it was.
const openaiCodex: Provider = { ...withAstra63(openaiCodexProvider()), name: "OpenAI Codex" };

const anthropic = anthropicProvider();

// Claude on an Anthropic Console API key: pi's anthropic models and api under
// this app's id. The durable runtime dispatches a request by its model's
// `provider` field (durable-models.ts), so the models carry that id too.
// "anthropic" is what stored transcripts call the removed subscription sign-in,
// and no provider answers to it. A Console key goes out as x-api-key.
const anthropicApiKey: Provider = createProvider({
	id: "anthropic-api",
	name: "Anthropic API",
	baseUrl: anthropic.baseUrl,
	auth: { apiKey: anthropic.auth.apiKey },
	models: anthropic.getModels().map((m) => ({ ...m, provider: "anthropic-api" })),
	api: anthropicMessagesApi(),
});

const openaiPlatform = withAstra63(openaiProvider());

// The durable registry reserves "openai" for the ChatGPT sign-in. The platform
// catalog has its own app id, but pi's Responses client uses its native id to
// interpret tool call IDs and reasoning when it replays the transcript.
const openaiApiKey = createProvider({
	id: "openai-api",
	name: "OpenAI API",
	baseUrl: openaiPlatform.baseUrl,
	auth: { apiKey: openaiPlatform.auth.apiKey },
	models: openaiPlatform.getModels().map((model) => ({ ...model, provider: "openai-api" })),
	api: {
		stream: (model, context, options) =>
			openaiPlatform.stream({ ...model, api: "openai-responses", provider: openaiPlatform.id }, context, options),
		streamSimple: (model, context, options) =>
			openaiPlatform.streamSimple({ ...model, api: "openai-responses", provider: openaiPlatform.id }, context, options),
	},
});

// Exported so the agent turn (src/legion/durable) reuses the exact same provider
// instances, model lookup, and OAuth/api-key resolution as streamChat. The keys
// are this app's ids, not pi's: our "openai" is pi's openai-codex.
export const providers: Record<ProviderId, Provider> = {
	openai: openaiCodex,
	"anthropic-api": anthropicApiKey,
	"openai-api": openaiApiKey,
	deepseek: deepseekProvider(),
	opencode: opencodeProvider(),
	"opencode-go": opencodeGoProvider(),
	openrouter: openrouterProvider(),
	"vercel-ai-gateway": vercelAIGatewayProvider(),
	huggingface: huggingfaceProvider(),
	nvidia: nvidiaProvider(),
	together: togetherProvider(),
	"qwen-token-plan": qwenTokenPlanProvider(),
	"qwen-token-plan-cn": qwenTokenPlanCnProvider(),
	moonshotai: moonshotaiProvider(),
	"moonshotai-cn": moonshotaiCnProvider(),
	zai: zaiProvider(),
	"zai-coding-cn": zaiCodingCnProvider(),
	groq: groqProvider(),
	"ant-ling": antLingProvider(),
	xiaomi: xiaomiProvider(),
	"xiaomi-token-plan-ams": xiaomiTokenPlanAmsProvider(),
	"xiaomi-token-plan-cn": xiaomiTokenPlanCnProvider(),
	"xiaomi-token-plan-sgp": xiaomiTokenPlanSgpProvider(),
	cerebras: cerebrasProvider(),
	fireworks: fireworksProvider(),
	"kimi-coding": kimiCodingProvider(),
	minimax: minimaxProvider(),
	"minimax-cn": minimaxCnProvider(),
	xai: xaiProvider(),
	// pi names it "Google"; the card and the model picker call it what the
	// product is called.
	google: { ...googleProvider(), name: "Gemini" },
	custom: customProvider,
};

// Every hostname the providers talk to: the provider's own baseUrl plus each
// model's, since a few providers (OpenCode) carry no provider-level baseUrl and
// name the endpoint per model. This is what the fetch bridge routes through
// Tauri — the webview CSP allows only 'self' and ipc:, so a host missing from
// this set is a provider that cannot make a single request.
export function bridgedHosts(): Set<string> {
	const hosts = new Set<string>();
	const add = (url: string | undefined) => {
		if (!url) return;
		let host: string;
		try {
			host = new URL(url).hostname;
		} catch {
			// A baseUrl that is not a URL belongs to a provider we cannot reach
			// anyway; one of them must not take the app's startup with it.
			return;
		}
		if (host) hosts.add(host);
	};
	// The custom endpoint is included when one is configured, but the fetch
	// bridge reads this set once at startup, so it also asks custom-provider.ts
	// per request (isCustomHost).
	for (const id of PROVIDER_IDS) {
		const provider = providers[id];
		add(provider.baseUrl);
		for (const model of provider.getModels()) add(model.baseUrl);
	}
	return hosts;
}

// The Codex backend defaults to a WebSocket transport, which a webview cannot
// use: the browser WebSocket API can't attach the Authorization /
// chatgpt-account-id headers pi sets, and the CSP forbids wss anyway. Force SSE
// (routed through the Tauri http bridge) for ChatGPT sign-in. Other providers
// keep pi's default.
export function transportFor(providerId: ProviderId): Transport | undefined {
	return providerId === "openai" ? "sse" : undefined;
}

// The custom endpoint's models come from credentials.json, not from pi. Every
// read below that hands out provider state applies the stored endpoint first,
// and startup calls restoreCustomProvider before the first model lookup (the
// settings load and the durable device), so a restart finds the model again.
function applyCustomEndpoint(creds: CredentialStore): void {
	const cred = creds.custom;
	configureCustomProvider(
		cred?.type === "custom" ? { baseUrl: cred.baseUrl, modelId: cred.modelId } : null,
	);
}

export async function restoreCustomProvider(): Promise<void> {
	applyCustomEndpoint(await loadCredentials());
}

// Store a custom endpoint that passed the tool-call probe and make it the
// active provider (single-active, like a saved key).
export async function saveCustomEndpoint(endpoint: CustomEndpoint, key: string): Promise<void> {
	await setActiveCredential("custom", { type: "custom", key, ...endpoint });
	configureCustomProvider(endpoint);
}

export async function listProviders(): Promise<ProviderInfo[]> {
	const creds = await loadCredentials();
	applyCustomEndpoint(creds);
	// Single-active: exactly one provider (or none) reports configured, even if a
	// legacy file carries several — activeProviderId picks the deterministic one.
	const active = activeProviderId(creds);
	return PROVIDER_IDS.map((id) => ({
		id,
		name: providers[id].name,
		authKind: AUTH_KIND[id],
		configured: id === active,
	}));
}

export async function setApiKey(id: ApiKeyProviderId, key: string): Promise<void> {
	// Single-active: saving a key signs out whichever provider was connected.
	await setActiveCredential(id, { type: "apiKey", key });
}

// One entry in the model picker: the catalog id, the name to show, and the
// context window behind that name. The window travels with the entry because it
// is shown (src/ai/model-label.ts) — the app offers every model the provider
// lists, so what a small window costs is stated instead of enforced.
export interface ModelChoice {
	id: string;
	label: string;
	contextWindow: number;
}

// Every model of `id`, in catalog order. Nothing is withheld: a window too small
// for a whole book is the user's call, and the reading path already gives up
// optional material and says so when the call does not fit (src/budget).
export function getModels(id: ProviderId): ModelChoice[] {
	return providers[id]
		.getModels()
		.map((m) => ({ id: m.id, label: m.name || m.id, contextWindow: m.contextWindow }));
}

// Whether `modelId` may be chosen for `id` — i.e. the catalog still carries it.
// A stored id that no longer resolves degrades into a notice rather than an app
// with no working AI (see enforceKnownModel).
export function isSelectableModel(id: ProviderId, modelId: string | null): boolean {
	return !!modelId && providers[id].getModels().some((m) => m.id === modelId);
}

// The model a freshly-activated provider defaults to: the widest context window
// it offers, catalog order breaking ties. pi exposes no "recommended" flag, and
// the window is the one property this app's own work turns on — a book plus its
// notes plus a conversation. So nothing is hidden from the picker, but nobody
// lands on a 128k model without having asked for it. Null only when the provider
// lists no models at all, which callers must handle rather than assume away.
// A provider's default when it is not simply the largest context window.
// Gemini's widest window is shared by every model since 2.5, so the rule alone
// would land on the oldest of them; the alias follows Google's current Pro.
const PREFERRED_MODEL: Partial<Record<ProviderId, string>> = {
	openai: "gpt-6.1-terra",
	"openai-api": "gpt-6.1-terra",
	google: "gemini-pro-latest",
};

export function defaultModelFor(id: ProviderId): string | null {
	const models = providers[id].getModels();
	const preferred = PREFERRED_MODEL[id];
	if (preferred && models.some((m) => m.id === preferred)) return preferred;
	let best: Model<Api> | null = null;
	for (const m of models) {
		if (!best || m.contextWindow > best.contextWindow) best = m;
	}
	return best?.id ?? null;
}

// Default provider/model to write after `id` becomes the active provider. Keeps
// the existing model when it already belongs to `id` (a re-login of the same
// provider), otherwise resets to that provider's default. Used by Settings so
// the default conversation chain follows the last provider signed in.
export function nextDefaultsForActive(
	defaultProviderId: string | null,
	defaultModelId: string | null,
	id: ProviderId,
): { defaultProviderId: ProviderId; defaultModelId: string | null } {
	const keep = defaultProviderId === id && isSelectableModel(id, defaultModelId);
	return { defaultProviderId: id, defaultModelId: keep ? defaultModelId : defaultModelFor(id) };
}

// What a device takes as its own provider and models the first time it keeps
// them in device.json rather than the synced settings.json (docs/36). The
// account's choice stands when it names the provider this device is signed in
// to; otherwise it was another device's, and this one starts on its own
// provider's defaults, everyday work following chat. Signed in to nothing, it
// has nothing to call and keeps nothing.
export function deviceModelFromAccount(
	account: Pick<Settings, "defaultProviderId" | "defaultModelId" | "everydayModelId">,
	signedIn: ProviderId | null,
): Pick<Settings, "defaultProviderId" | "defaultModelId" | "everydayModelId"> {
	if (!signedIn) return { defaultProviderId: null, defaultModelId: null, everydayModelId: null };
	if (account.defaultProviderId === signedIn) {
		return {
			defaultProviderId: signedIn,
			defaultModelId: account.defaultModelId ?? defaultModelFor(signedIn),
			everydayModelId: account.everydayModelId,
		};
	}
	return { ...nextDefaultsForActive(null, null, signedIn), everydayModelId: null };
}

// The provider this device holds a live credential for, or null.
export async function signedInProvider(): Promise<ProviderId | null> {
	const creds = await loadCredentials();
	applyCustomEndpoint(creds);
	return activeProviderId(creds);
}

// The credential for a call to a provider, and the gate every model call passes
// on its way to one: streamChat and the voice front (resolveCall), every durable
// turn (durable-models.ts auth), web search and image generation all ask here.
// Throws AiDisabledError while this account's AI switch is off
// (platform/ai-access, docs/platform/713).
export async function resolveApiKey(id: ProviderId): Promise<string> {
	await assertAiEnabled();
	if (id === "openai") {
		const token = await getValidOpenAIAuth();
		if (!token) throw new Error("OpenAI is not connected. Open Settings to sign in with ChatGPT.");
		return token;
	}
	const creds = await loadCredentials();
	const cred = creds[id];
	if (id === "custom" && cred?.type === "custom") return cred.key;
	if (!cred || cred.type !== "apiKey")
		throw new Error(`${providers[id].name} is not connected. Open Settings to add an API key.`);
	return cred.key;
}

// A model whose input modalities include "image" can be sent picture content.
// pi's Model metadata carries `input: ("text" | "image")[]`; DeepSeek is
// text-only, Anthropic claude is vision, OpenAI depends on the model.
export function modelSupportsImages(providerId: ProviderId, modelId: string): boolean {
	const model = providers[providerId]?.getModels().find((m) => m.id === modelId);
	return !!model?.input.includes("image");
}

// Whether the talk model (the default one) takes images: what gates a paste
// before it is staged. False while no default model is set.
export function defaultModelTakesImages(s: Pick<Settings, "defaultProviderId" | "defaultModelId">): boolean {
	return !!(
		s.defaultProviderId &&
		s.defaultModelId &&
		modelSupportsImages(s.defaultProviderId as ProviderId, s.defaultModelId)
	);
}

// Everything a call needs before it can stream: the provider, the looked-up
// model, credentials, transport, and the reasoning level gated against the
// model's support. Shared by streamChat and the agent loop so the model lookup
// and the image gate have one wording. Throws on an unknown model, on images
// sent to a text-only model (pi would silently drop them to a placeholder, so
// the user's picture would vanish without a word), and on missing credentials —
// both callers funnel a throw into onError.
export async function resolveCall(
	providerId: ProviderId,
	modelId: string,
	messages: ChatMessage[],
	reasoning?: ThinkingLevel,
): Promise<{
	provider: Provider;
	model: Model<Api>;
	apiKey: string;
	transport: Transport | undefined;
	reasoning: ThinkingLevel | undefined;
}> {
	// A job filed by an older build can name a provider this one no longer has
	// (a queued book translation keeps the model it was asked for with).
	const provider: Provider | undefined = providers[providerId];
	if (!provider) throw new Error(`The provider "${providerId}" is not connected. Open Settings to connect one.`);
	const model = provider.getModels().find((m) => m.id === modelId);
	if (!model) throw new Error(`unknown model '${modelId}' for ${provider.name}`);

	if (messages.some((m) => m.images?.length) && !model.input.includes("image")) {
		throw new Error(
			`${model.name || modelId} can't read images. Switch to a vision-capable model to send pictures.`,
		);
	}

	return {
		provider,
		model: model as Model<Api>,
		apiKey: await resolveApiKey(providerId),
		transport: transportFor(providerId),
		// Silently omit reasoning on models that don't support it.
		reasoning: reasoning && model.reasoning ? reasoning : undefined,
	};
}

export function toPiMessages(messages: ChatMessage[]): Message[] {
	return messages.map((m): Message => {
		if (m.role === "user") {
			if (!m.images?.length && !m.parts?.length) {
				return { role: "user", content: m.text, timestamp: Date.now() };
			}
			// Text in parts, or text with images, goes as a content array. pi maps
			// image items to each provider's shape (Anthropic base64 source / OpenAI
			// data URL).
			const content = [
				...(m.text ? [{ type: "text" as const, text: m.text }] : []),
				...(m.parts ?? []).filter(Boolean).map((text) => ({ type: "text" as const, text })),
				...(m.images ?? []).map((im) => ({ type: "image" as const, data: im.data, mimeType: im.mediaType })),
			];
			return { role: "user", content, timestamp: Date.now() };
		}
		// Replaying history only needs role + content; the rest of AssistantMessage
		// is response metadata pi fills on output, not required as input.
		//
		// Do not add `timestamp` here without adding `usage` in the same edit, and
		// read docs/pitfall/64 before touching this line at all. pi's token
		// estimator runs on every single call (clampMaxTokensToContext, via
		// buildBaseOptions) and reaches for `usage` on any assistant turn whose
		// timestamp is not older than the messages before it. No timestamp is what
		// keeps that comparison false; a timestamp without a usage makes it throw,
		// on every AI call in the app.
		return { role: "assistant", content: [{ type: "text", text: m.text }] } as unknown as Message;
	});
}

// The simple-stream contract, matched by Provider.streamSimple and by a scripted
// fake in tests. Injected so the streaming core runs without a real provider.
export type SimpleStreamFn = (
	model: Model<Api>,
	context: TranscriptContext,
	options: SimpleStreamOptions,
) => AssistantMessageEventStream;

// Client-side retries for the request that opens the stream. pi has the loop
// inlined in every api we reach (retryProviderRequest) but defaults it to 0,
// so until it is passed there are none: a 503 with `retry-after: 1` fails the
// call a millisecond later and the server is asked once. Two retries turn the
// same 503 into a reply about two seconds later.
//
// This only wraps establishing the request. A stream that opens and then goes
// quiet is the stall watchdog's business (src/legion/durable/watchdog.ts); the two do not
// overlap. maxRetryDelayMs stays at pi's default, so a server asking for a wait
// longer than a minute still fails fast and lands in the watchdog's hands with
// the requested delay in the message.
export const DEFAULT_MAX_RETRIES = 2;

export interface StreamChatCoreParams {
	stream: SimpleStreamFn;
	model: Model<Api>;
	apiKey?: string;
	systemPrompt?: string;
	// Already converted to pi's Message shape.
	messages: Message[];
	signal?: AbortSignal;
	// Already gated against the model's reasoning support; undefined = off.
	reasoning?: ThinkingLevel;
	// Provider transport preference (SSE for OpenAI; see transportFor).
	transport?: Transport;
	// Provider-required headers, already decided from the provider id and the
	// call's session (streamChat). Data rather than a lookup, so the injected
	// stream in tests is handed exactly what pi would be.
	headers?: ProviderHeaders;
	// pi's own session id, set only for the providers whose models ask pi to
	// send session-affinity headers (src/ai/call-setup.ts). Decided from the
	// same session value as `headers`, so a call can never name one conversation
	// in a header and another one here.
	sessionId?: string;
	// Client-side retries on the opening request; DEFAULT_MAX_RETRIES when unset.
	maxRetries?: number;
	// See StreamChatOptions; left out of pi's options when unset.
	cacheRetention?: CacheRetention;
	// Who is spending this call (see StreamChatOptions). Optional here and only
	// here: tests drive this core directly with a fake stream, and those calls
	// are not spending anything to account for. streamChat always passes it.
	spend?: ModelCallContext;
	onDelta(text: string): void;
	onThinking?(delta: string): void;
	onResponse?: ResponseHead;
	onDone(fullText: string, assistant?: StreamOutcome): void;
	onError(message: string, assistant?: StreamOutcome): void;
}

// Provider-injected streaming core. text_delta builds the visible reply;
// thinking_delta is routed only to onThinking so raw thinking never leaks into
// `full`. reasoning rides the streamSimple options (undefined omits thinking).
// The `done` event carries the assembled AssistantMessage; it is kept and handed
// to onDone after the iterator drains, so the accounting for a turn (usage,
// responseId) is available on this path too and not only in the agent loop.
export async function streamChatCore(params: StreamChatCoreParams): Promise<void> {
	const { stream, model, apiKey, systemPrompt, messages, signal, reasoning, transport, headers } = params;
	const { sessionId, spend, cacheRetention } = params;
	const { onDelta, onThinking, onResponse, onDone, onError } = params;
	const maxRetries = params.maxRetries ?? DEFAULT_MAX_RETRIES;
	// One line per call, whichever way it ends: a call that failed still spent
	// the input it sent. Called on exactly one of the three exits below.
	const record = (assistant: StreamOutcome | undefined, ok: boolean): void => {
		if (!spend) return;
		recordModelCall({
			...spend,
			provider: model.provider,
			model: model.id,
			usage: assistant?.usage,
			ok,
		});
	};
	try {
		const s = stream(
			model,
			normalizeContext({ systemPrompt, messages }),
			{ apiKey, signal, reasoning, transport, maxRetries, headers, sessionId, onResponse, ...(cacheRetention ? { cacheRetention } : {}) },
		);
		let full = "";
		let final: StreamOutcome | undefined;
		for await (const ev of s) {
			if (ev.type === "text_delta") {
				full += ev.delta;
				onDelta(ev.delta);
			} else if (ev.type === "thinking_delta") {
				onThinking?.(ev.delta);
			} else if (ev.type === "done") {
				final = ev.message;
			} else if (ev.type === "error") {
				record(ev.error, false);
				onError(ev.error.errorMessage || "stream error", ev.error);
				return;
			}
		}
		record(final, true);
		onDone(full, final);
	} catch (e) {
		record(undefined, false);
		onError(errMsg(e));
	}
}

export async function streamChat(options: StreamChatOptions): Promise<void> {
	const { providerId, modelId, systemPrompt, messages, signal, reasoning, sessionId, spend, cacheRetention, cacheKey } = options;
	const { onDelta, onThinking, onResponse, onDone, onError } = options;
	try {
		const call = await resolveCall(providerId, modelId, messages, reasoning);
		await streamChatCore({
			stream: (m, ctx, opts) => call.provider.streamSimple(m, ctx, opts),
			model: call.model,
			apiKey: call.apiKey,
			systemPrompt,
			messages: toPiMessages(messages),
			signal,
			reasoning: call.reasoning,
			transport: call.transport,
			spend,
			cacheRetention,
			// Decided here, where the provider id is known, and passed down as data.
			// Both halves come from the one session value.
			...providerCallSetup(providerId, sessionId),
			...(cacheRetention === "none" ? {} : cacheKeySetup(providerId, cacheKey)),
			onDelta,
			onThinking,
			onResponse,
			onDone,
			onError,
		});
	} catch (e) {
		// The call never reached a provider — no credentials, an unknown model, a
		// rejected image. It is still a call that was made, and a line of zeros
		// says so; the ids are the ones it was going to use.
		recordModelCall({ ...spend, provider: providerId, model: modelId, ok: false });
		onError(errMsg(e));
	}
}
