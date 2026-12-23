// account.json's writers. Every write is a read, a change and a save, run one
// after another, so one field's write never puts back another field's old value.
// A session obtained before a sign-out is not stored after it: the token
// requests take a while, and the sign-out may land meanwhile.

import { createSerialQueue } from "../app/serial-queue";
import { usesGoogleAccount, type AccountState } from "./report";
import { isStandaloneProvider, type SupabaseSession } from "./supabase";

export interface AccountIo {
  load: () => Promise<AccountState>;
  save: (state: AccountState) => Promise<void>;
}

export interface AccountStore {
  update(change: (state: AccountState) => AccountState): Promise<void>;
  // Stores the sessions of one operation. Taken when the operation starts; once
  // the session has been cleared since, it stores nothing.
  sessionWriter(): (session: SupabaseSession, expected?: SupabaseSession) => Promise<boolean>;
  standaloneSignInWriter(): (session: SupabaseSession) => Promise<boolean>;
  appleSignInWriter(): (session: SupabaseSession) => Promise<boolean>;
  selectGoogleAccount(): Promise<boolean>;
  markDriveOnly(): Promise<void>;
  dismissWelcome(): Promise<void>;
  clearSession(opts?: { googleOnly?: boolean; expected?: SupabaseSession }): Promise<boolean>;
}

export function createAccountStore(io: AccountIo): AccountStore {
  const queue = createSerialQueue();
  let identityVersion = 0;

  function sameSession(current: SupabaseSession | null, expected: SupabaseSession): boolean {
    return current?.provider === expected.provider && current?.refreshToken === expected.refreshToken;
  }

  function standaloneSignInWriter() {
    const since = identityVersion;
    return (session: SupabaseSession) =>
      queue.run(async () => {
        if (identityVersion !== since) return false;
        await io.save({ ...(await io.load()), driveOnly: true, session });
        identityVersion++;
        return true;
      });
  }

  return {
    update: (change) => queue.run(async () => io.save(change(await io.load()))),

    sessionWriter() {
      const since = identityVersion;
      return (session, expected) =>
        queue.run(async () => {
          if (identityVersion !== since) return false;
          const state = await io.load();
          if (expected && !sameSession(state.session, expected)) return false;
          if (!isStandaloneProvider(session.provider) && !usesGoogleAccount(state)) return false;
          await io.save({ ...state, session });
          return true;
        });
    },

    standaloneSignInWriter,

    appleSignInWriter: standaloneSignInWriter,

    selectGoogleAccount: () =>
      queue.run(async () => {
        const state = await io.load();
        if (!state.driveOnly || isStandaloneProvider(state.session?.provider)) return false;
        const { driveOnly: _, ...next } = state;
        await io.save(next);
        identityVersion++;
        return true;
      }),

    markDriveOnly: () =>
      queue.run(async () => {
        const state = await io.load();
        if (!state.session && !state.driveOnly) await io.save({ ...state, driveOnly: true });
      }),

    dismissWelcome: () =>
      queue.run(async () => {
        const state = await io.load();
        if (!state.welcomeDismissed) await io.save({ ...state, welcomeDismissed: true });
      }),

    // Counted after the save, so an operation starting while it runs, which may
    // still read the old session, is refused as well.
    clearSession: (opts) =>
      queue.run(async () => {
        const state = await io.load();
        if (opts?.googleOnly && !usesGoogleAccount(state)) return false;
        if (opts?.expected && !sameSession(state.session, opts.expected)) return false;
        if (state.session) {
          await io.save({
            ...state,
            ...(isStandaloneProvider(state.session.provider) ? { driveOnly: true } : {}),
            session: null,
          });
        }
        identityVersion++;
        return true;
      }),
  };
}
