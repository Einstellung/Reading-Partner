// account.json's writers. Every write is a read, a change and a save, run one
// after another, so one field's write never puts back another field's old value.
// A session obtained before a sign-out is not stored after it: the token
// requests take a while, and the sign-out may land meanwhile.

import type { AccountState } from "./report";
import type { SupabaseSession } from "./supabase";

export interface AccountIo {
  load: () => Promise<AccountState>;
  save: (state: AccountState) => Promise<void>;
}

export interface AccountStore {
  update(change: (state: AccountState) => AccountState): Promise<void>;
  // Stores the sessions of one operation. Taken when the operation starts; once
  // the session has been cleared since, it stores nothing.
  sessionWriter(): (session: SupabaseSession) => Promise<void>;
  // The Supabase session belongs to the Google account being left.
  clearSession(): Promise<void>;
}

export function createAccountStore(io: AccountIo): AccountStore {
  let tail: Promise<unknown> = Promise.resolve();
  let clears = 0;

  function inTurn(work: () => Promise<void>): Promise<void> {
    const mine = tail.then(work);
    tail = mine.catch(() => {});
    return mine;
  }

  return {
    update: (change) => inTurn(async () => io.save(change(await io.load()))),

    sessionWriter() {
      const since = clears;
      return (session) =>
        inTurn(async () => {
          if (clears !== since) return;
          await io.save({ ...(await io.load()), session });
        });
    },

    // Counted after the save, so an operation starting while it runs, which may
    // still read the old session, is refused as well.
    clearSession: () =>
      inTurn(async () => {
        const state = await io.load();
        if (state.session) await io.save({ ...state, session: null });
        clears++;
      }),
  };
}
