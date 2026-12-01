// The AI switch's state bound to the host: ai-access.json in AppData. Like
// account.json and license.json it is in no palace kind, so it never syncs.
// Kept apart from index.ts so src/ai can import the gate without pulling in the
// Google sign-in and the Supabase session behind the check.

import { appData } from "../app/appdata";
import { writeTextAtomic } from "../app/atomic-fs";
import { LOCALES } from "../../i18n/locale";
import { t, translatorFor } from "../../i18n/translate";
import { parseAiAccessState } from "./decide";
import { createAiAccess } from "./guard";

export { AiDisabledError } from "./guard";

const AI_ACCESS_FILE = "ai-access.json";

export const aiAccess = createAiAccess({
  load: async () =>
    (await appData.exists(AI_ACCESS_FILE))
      ? parseAiAccessState(JSON.parse(await appData.readText(AI_ACCESS_FILE)))
      : parseAiAccessState(null),
  save: (state) => writeTextAtomic(AI_ACCESS_FILE, JSON.stringify(state, null, 2)),
  now: Date.now,
  message: () => t("chat.errors.aiDisabled"),
});

export function isAiDisabled(): Promise<boolean> {
  return aiAccess.isDisabled();
}

export function assertAiEnabled(): Promise<void> {
  return aiAccess.assertEnabled();
}

// The sentence to show in place of a reply when a failure's text is the switch
// being off, in the current language; null for any other failure. Matched
// against every language, because the text was written when the call failed
// and may have been wrapped on the way ("API key auth failed for provider …:").
export function aiDisabledReply(failureText: string): string | null {
  for (const locale of LOCALES) {
    if (failureText.includes(translatorFor(locale)("chat.errors.aiDisabled"))) return t("chat.errors.aiDisabled");
  }
  return null;
}
