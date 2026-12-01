// The per-account AI switch (docs/platform/713, "AI 开关"): what this device
// believes about its account's ai_disabled flag, and how a server answer moves
// that belief. Pure; the file, the request and the schedule are elsewhere.
//
// Sticky by design. Never asked is allowed. Once the server says disabled, it
// stays disabled until a later answer for a signed-in account says enabled:
// signing out and failing to reach the server both keep what was last known.

export interface AiAccessState {
  disabled: boolean;
  // Epoch ms of the last server answer, null when none has arrived.
  checkedAt: number | null;
  // The account that answer was for.
  userId: string | null;
}

export const NEVER_CHECKED: AiAccessState = { disabled: false, checkedAt: null, userId: null };

// What one check came back with. Only "answer" moves the state.
export type AiAccessAnswer =
  | { kind: "answer"; userId: string; disabled: boolean }
  | { kind: "signed-out" }
  | { kind: "unreachable" };

// ai-access.json as it was written; anything unreadable is never checked.
export function parseAiAccessState(raw: unknown): AiAccessState {
  if (!raw || typeof raw !== "object") return NEVER_CHECKED;
  const r = raw as Record<string, unknown>;
  return {
    disabled: r.disabled === true,
    checkedAt: typeof r.checkedAt === "number" ? r.checkedAt : null,
    userId: typeof r.userId === "string" ? r.userId : null,
  };
}

export function applyAiAccessAnswer(state: AiAccessState, answer: AiAccessAnswer, now: number): AiAccessState {
  if (answer.kind !== "answer") return state;
  return { disabled: answer.disabled, checkedAt: now, userId: answer.userId };
}

// The accounts row PostgREST answered with: an array of zero or one rows. No
// row is allowed; null means the body was not an answer at all.
export function parseAccountRow(body: unknown): { disabled: boolean } | null {
  if (!Array.isArray(body)) return null;
  if (body.length === 0) return { disabled: false };
  const row = body[0] as Record<string, unknown> | null;
  if (!row || typeof row !== "object") return null;
  const flag = row.ai_disabled;
  if (flag === undefined || flag === null) return { disabled: false };
  if (typeof flag !== "boolean") return null;
  return { disabled: flag };
}
