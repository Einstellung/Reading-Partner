// One read of this account's ai_disabled flag (docs/platform/713, "AI 开关"):
// the account's own row straight from PostgREST, with the Supabase session the
// license check uses. No Edge Function and no signature: the row-level policy
// already lets a signed-in user read their own row and nothing else. The
// session and fetch are injected so the flow is tested without a network.

import type { SessionOutcome } from "../account/session";
import { tableUrl, type FetchLike, type SupabaseBackend } from "../account/supabase";
import { parseAccountRow, type AiAccessAnswer } from "./decide";

export interface AiAccessCheckDeps {
  backend: SupabaseBackend;
  session: (opts?: { forceRefresh?: boolean }) => Promise<SessionOutcome>;
  fetch: FetchLike;
}

export function accountRowUrl(backend: SupabaseBackend, userId: string): string {
  return `${tableUrl(backend, "accounts")}?select=ai_disabled&user_id=eq.${encodeURIComponent(userId)}`;
}

// Never throws. A 401 is asked again once with a forced refresh, as the license
// check does.
export async function checkAiAccess(deps: AiAccessCheckDeps): Promise<AiAccessAnswer> {
  if (!deps.backend.url) return { kind: "unreachable" };
  for (const forceRefresh of [false, true]) {
    const outcome = await deps.session(forceRefresh ? { forceRefresh } : {});
    if (outcome.kind === "signed-out") return { kind: "signed-out" };
    if (outcome.kind === "unreachable") return { kind: "unreachable" };
    const { session } = outcome;
    let res: Response;
    try {
      res = await deps.fetch(accountRowUrl(deps.backend, session.userId), {
        method: "GET",
        headers: {
          apikey: deps.backend.key,
          Authorization: `Bearer ${session.accessToken}`,
          Accept: "application/json",
        },
      });
    } catch {
      return { kind: "unreachable" };
    }
    if (res.status === 401 && !forceRefresh) continue;
    if (!res.ok) return { kind: "unreachable" };
    let row: { disabled: boolean } | null;
    try {
      row = parseAccountRow(await res.json());
    } catch {
      row = null;
    }
    if (!row) return { kind: "unreachable" };
    return { kind: "answer", userId: session.userId, disabled: row.disabled };
  }
  return { kind: "unreachable" };
}
