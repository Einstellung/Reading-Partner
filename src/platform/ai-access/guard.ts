// The one gate every model call passes (docs/platform/713, "AI 开关"): the
// remembered state of this account's switch, read once from its file and then
// held in memory, and the assertion the credential lookups make before a key
// leaves the store. Host-free; state.ts binds it to AppData.

import { applyAiAccessAnswer, NEVER_CHECKED, type AiAccessAnswer, type AiAccessState } from "./decide";

// Thrown in place of a credential while the switch is off. The message is the
// sentence the reader sees, in the UI language of the moment.
export class AiDisabledError extends Error {
  override name = "AiDisabledError";
}

export interface AiAccessDeps {
  load: () => Promise<AiAccessState>;
  save: (state: AiAccessState) => Promise<void>;
  now: () => number;
  message: () => string;
}

export interface AiAccess {
  isDisabled: () => Promise<boolean>;
  // Throws AiDisabledError while the switch is off.
  assertEnabled: () => Promise<void>;
  // Folds a check's answer in and writes the file when anything changed.
  record: (answer: AiAccessAnswer) => Promise<void>;
  current: () => Promise<AiAccessState>;
}

export function createAiAccess(deps: AiAccessDeps): AiAccess {
  let state: AiAccessState | null = null;
  let loading: Promise<AiAccessState> | null = null;

  function current(): Promise<AiAccessState> {
    if (state) return Promise.resolve(state);
    loading ??= deps
      .load()
      .catch(() => NEVER_CHECKED)
      .then((loaded) => (state ??= loaded));
    return loading;
  }

  return {
    current,
    isDisabled: async () => (await current()).disabled,
    assertEnabled: async () => {
      if ((await current()).disabled) throw new AiDisabledError(deps.message());
    },
    record: async (answer) => {
      const prev = await current();
      const next = applyAiAccessAnswer(prev, answer, deps.now());
      if (next === prev) return;
      state = next;
      await deps.save(next).catch(() => {});
    },
  };
}
