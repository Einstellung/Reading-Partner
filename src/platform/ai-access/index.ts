// The per-account AI switch bound to the host (docs/platform/713, "AI 开关"):
// the Supabase session from account.json, the http plugin, the Google sign-in
// and the window's foreground edge. Runs whether or not licensing is on and
// whatever the device-report consent says; a signed-out device asks nothing and
// sees nothing.

import { observeAppLifecycle } from "../app/lifecycle";
import { cleanTauriFetch } from "../app/tauri-fetch";
import { ACCOUNT_BACKEND, accountSession } from "../account";
import { subscribeSyncStatus } from "../sync";
import { freshIdToken } from "../sync/auth";
import { checkAiAccess } from "./check";
import { createAiAccessSchedule } from "./schedule";
import { aiAccess } from "./state";

export { aiDisabledReply, assertAiEnabled, isAiDisabled, AiDisabledError } from "./state";

// Fires when the Google sign-in flips, not on every sync status change.
function observeSignIn(onChange: () => void): () => void {
  let last: boolean | null = null;
  return subscribeSyncStatus((status) => {
    if (last !== null && status.signedIn !== last) onChange();
    last = status.signedIn;
  });
}

const schedule = createAiAccessSchedule({
  check: async () => {
    const answer = await checkAiAccess({
      backend: ACCOUNT_BACKEND,
      session: (opts) => accountSession(freshIdToken, opts),
      fetch: (url, init) => cleanTauriFetch(url, init),
    });
    await aiAccess.record(answer);
  },
  now: Date.now,
  observeForeground: (onForeground) => observeAppLifecycle(window, { onForeground, onBackground: () => {} }),
  observeSignIn,
});

let started = false;

// Once per process, from the entry point.
export function startAiAccessChecks(): void {
  if (started) return;
  started = true;
  schedule.start();
}
