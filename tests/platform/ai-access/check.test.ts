// One read of the account's ai_disabled flag over PostgREST
// (src/platform/ai-access/check.ts), with a scripted session and fetch.

import { expect, test } from "bun:test";
import type { SessionOutcome } from "../../../src/platform/account/session";
import { accountRowUrl, checkAiAccess, type AiAccessCheckDeps } from "../../../src/platform/ai-access/check";

const backend = { url: "https://ref.supabase.co/", key: "pk" };

function session(token: string, userId = "11111111-2222-3333-4444-555555555555"): SessionOutcome {
  return { kind: "session", session: { accessToken: token, refreshToken: "r", expiresAt: 0, userId } };
}

function harness(outcomes: SessionOutcome[], responses: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const sessions: { forceRefresh?: boolean }[] = [];
  const deps: AiAccessCheckDeps = {
    backend,
    session: async (opts = {}) => {
      sessions.push(opts);
      return outcomes.shift() ?? { kind: "signed-out" };
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (!next) throw new Error("no response scripted");
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return { deps, calls, sessions };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("reads the own row with the publishable key and the access token", async () => {
  const h = harness([session("at")], [json([{ ai_disabled: true }])]);
  const answer = await checkAiAccess(h.deps);
  expect(answer).toEqual({ kind: "answer", userId: "11111111-2222-3333-4444-555555555555", disabled: true });
  expect(h.calls).toHaveLength(1);
  expect(h.calls[0]!.url).toBe(
    "https://ref.supabase.co/rest/v1/accounts?select=ai_disabled&user_id=eq.11111111-2222-3333-4444-555555555555",
  );
  expect(h.calls[0]!.init.method).toBe("GET");
  const headers = h.calls[0]!.init.headers as Record<string, string>;
  expect(headers.apikey).toBe("pk");
  expect(headers.Authorization).toBe("Bearer at");
});

test("no row answers enabled", async () => {
  const h = harness([session("at")], [json([])]);
  expect(await checkAiAccess(h.deps)).toMatchObject({ kind: "answer", disabled: false });
});

test("signed out asks nothing", async () => {
  const h = harness([{ kind: "signed-out" }], []);
  expect(await checkAiAccess(h.deps)).toEqual({ kind: "signed-out" });
  expect(h.calls).toHaveLength(0);
});

test("no session, no network, a server error or a strange body are unreachable", async () => {
  expect(await checkAiAccess(harness([{ kind: "unreachable", userId: null }], []).deps)).toEqual({ kind: "unreachable" });
  expect(await checkAiAccess(harness([session("at")], [new TypeError("offline")]).deps)).toEqual({ kind: "unreachable" });
  expect(await checkAiAccess(harness([session("at")], [json({}, 500)]).deps)).toEqual({ kind: "unreachable" });
  expect(await checkAiAccess(harness([session("at")], [new Response("<html>", { status: 200 })]).deps)).toEqual({
    kind: "unreachable",
  });
});

test("a 401 refreshes the session once and asks again", async () => {
  const h = harness([session("old"), session("new")], [json({}, 401), json([{ ai_disabled: false }])]);
  expect(await checkAiAccess(h.deps)).toMatchObject({ kind: "answer", disabled: false });
  expect(h.sessions).toEqual([{}, { forceRefresh: true }]);
  expect((h.calls[1]!.init.headers as Record<string, string>).Authorization).toBe("Bearer new");

  const twice = harness([session("a"), session("b")], [json({}, 401), json({}, 401)]);
  expect(await checkAiAccess(twice.deps)).toEqual({ kind: "unreachable" });
  expect(twice.calls).toHaveLength(2);
});

test("an empty backend url asks nothing", async () => {
  const h = harness([session("at")], []);
  expect(await checkAiAccess({ ...h.deps, backend: { url: "", key: "" } })).toEqual({ kind: "unreachable" });
  expect(h.sessions).toHaveLength(0);
});

test("the user id is encoded into the filter", () => {
  expect(accountRowUrl(backend, "a&b")).toContain("user_id=eq.a%26b");
});
