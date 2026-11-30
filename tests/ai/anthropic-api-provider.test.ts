// Claude on an Anthropic Console API key ("anthropic-api", src/ai/providers.ts):
// pi's anthropic catalog under this app's id, and x-api-key on the wire. It is
// the only Claude provider: the subscription sign-in ("anthropic") is gone. Nothing reaches the network: credentials are spied and fetch is
// replaced for the one request the wire test makes. Run: bun test.

import { afterEach, expect, spyOn, test } from "bun:test";
import { normalizeContext } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { createAppModels } from "../../src/ai/durable-models";
import {
	AUTH_KIND,
	getModels,
	isApiKeyProvider,
	modelSupportsImages,
	providers,
	resolveApiKey,
} from "../../src/ai/providers";
import * as credentials from "../../src/ai/auth/credentials";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

test("it is a key provider, and the subscription sign-in is not offered", () => {
	expect(AUTH_KIND["anthropic-api"]).toBe("apiKey");
	expect(isApiKeyProvider("anthropic-api")).toBe(true);
	expect("anthropic" in AUTH_KIND).toBe(false);
	expect("anthropic" in providers).toBe(false);
});

test("it offers pi's anthropic models, each under this app's id", () => {
	const sub = anthropicProvider().getModels();
	const key = providers["anthropic-api"].getModels();
	expect(key.map((m) => m.id)).toEqual(sub.map((m) => m.id));
	for (const m of key) {
		expect(m.provider).toBe("anthropic-api");
		expect(m.api).toBe("anthropic-messages");
	}
	expect(getModels("anthropic-api").length).toBeGreaterThan(0);
});

test("vision carries over model for model", () => {
	for (const m of anthropicProvider().getModels()) {
		expect(modelSupportsImages("anthropic-api", m.id)).toBe(m.input.includes("image"));
	}
	expect(getModels("anthropic-api").some((m) => modelSupportsImages("anthropic-api", m.id))).toBe(true);
});

test("the stored key is what a call carries, whatever the file still holds from the sign-in", async () => {
	spyOn(credentials, "loadCredentials").mockResolvedValue({
		"anthropic-api": { type: "apiKey", key: "sk-ant-api03-k" },
		anthropic: { type: "oauth", access: "sk-ant-oat-should-not", refresh: "r", expires: 1 },
	} as any);
	expect(await resolveApiKey("anthropic-api")).toBe("sk-ant-api03-k");
});

test("with no key saved the error says to add one", async () => {
	spyOn(credentials, "loadCredentials").mockResolvedValue({} as any);
	await expect(resolveApiKey("anthropic-api")).rejects.toThrow("Open Settings to add an API key.");
});

test("a Console key goes on the wire as x-api-key, without the Claude Code identity", async () => {
	let seen: { url: string; headers: Headers; body: any } | undefined;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const req = new Request(input, init);
		seen = { url: req.url, headers: req.headers, body: JSON.parse(await req.text()) };
		return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "stop" } }), {
			status: 400,
			headers: { "content-type": "application/json" },
		});
	}) as typeof fetch;
	const model = providers["anthropic-api"].getModels()[0];
	const stream = providers["anthropic-api"].streamSimple(
		model,
		normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: Date.now() }] }),
		{ apiKey: "sk-ant-api03-k", maxRetries: 0 },
	);
	for await (const _ of stream) {
		// Drain; the 400 ends the stream.
	}
	expect(seen).toBeDefined();
	expect(new URL(seen!.url).hostname).toBe("api.anthropic.com");
	expect(seen!.headers.get("x-api-key")).toBe("sk-ant-api03-k");
	expect(seen!.headers.get("authorization")).toBeNull();
	expect(seen!.headers.get("anthropic-beta") ?? "").not.toContain("oauth");
	expect(JSON.stringify(seen!.body.system ?? "")).not.toContain("Claude Code");
});

test("durable turns reach it, and nothing answers to the sign-in's id", () => {
	const models = createAppModels();
	const id = anthropicProvider().getModels()[0]!.id;
	expect(models.getModel("anthropic-api", id)?.provider).toBe("anthropic-api");
	expect(models.getProvider("anthropic-api")?.name).toBe(providers["anthropic-api"].name);
	expect(models.getModel("anthropic", id)).toBeUndefined();
	expect(models.getProvider("anthropic")).toBeUndefined();
});
