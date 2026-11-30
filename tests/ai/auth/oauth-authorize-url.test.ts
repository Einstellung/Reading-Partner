// The authorize URL the subscription login opens, byte for byte. It is a
// third-party endpoint nothing here can test against, so the query — the
// params, their values and their order — is pinned to what shipped. Run: bun test.

import { expect, test } from "bun:test";
import { buildAuthUrl as openaiAuthUrl } from "../../../src/ai/auth/openai-oauth";

const CHALLENGE = "the-challenge";
const STATE = "the-state";

// The paste fallback opens the same URL; there is no second one.
test("the OpenAI authorize URL is unchanged", () => {
  expect(openaiAuthUrl(CHALLENGE, STATE)).toBe(
    "https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&scope=openid+profile+email+offline_access&code_challenge=the-challenge&code_challenge_method=S256&state=the-state&id_token_add_organizations=true&codex_cli_simplified_flow=true&originator=pi",
  );
});
