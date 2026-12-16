// The one statement tool the reader's own words go through (docs/48, "读者自己写"):
// mounted in the reading conversation, called when the reader says something
// about themselves that is worth keeping past this turn.
//
// Reading only. How a person reads is visible in the reading conversation and
// nowhere else, so the info side does not mount this.
//
// Everything except `text` is the program's: `author` is always "reader" here —
// this tool exists to record what they said, and what the model concluded on its
// own is an observation — and the evidence is the message they just sent,
// anchored by the turn the tool is mounted in rather than named by the model.
// The measured reason is in memory/observations/tools.ts: 76 of 298 model-written
// message anchors on one real store resolved against no message at all.

import { Type } from "typebox";
import type { AgentTool } from "../../legion/durable/contract";
import { messageAnchor, type AnchoredMessage } from "../observations/anchors";
import { validateStatementWrite } from "../observations/guardrails";
import {
  isMasteryEvidenceLevel,
  MASTERY_EVIDENCE_LEVELS,
  type MasteryEvidenceLevel,
} from "../observations/types";
import { anchorSpan } from "./dates";
import type { StatementStore } from "./store";
import { isStatementKind, STATEMENT_KINDS, type CreateStatementInput } from "./types";
import { t } from "../../i18n";

// The message this turn is answering, in the shape an anchor is made of.
export type ReaderMessage = Pick<AnchoredMessage, "id" | "ts" | "threadId"> & { role: "user" | "ai" };

export interface StatementToolContext {
  // Only the three operations this tool performs, so a caller can hand it a
  // narrower object than the whole store and a test needs no file behind it.
  store: Pick<StatementStore, "getStatement" | "createStatement" | "supersede">;
  // The message the reader sent this turn, already appended to the thread and so
  // already carrying its id (platform/app/threads.ts mints one in `append`).
  // Null where the turn is not answering anything the reader typed — a kickoff,
  // a replay — and then the tool is not mounted at all rather than mounted with
  // nothing to point at.
  message?: ReaderMessage | null;
  // The thread the message is stored in, for the half of the anchor that is the
  // "<threadId>:<ts>" pair (anchors.ts).
  threadId?: string;
}

// The reader's message for this turn: the last one they sent. Exported so the
// caller assembling a turn picks it the same way this tool would, and so the
// choice is testable without a turn.
export function latestReaderMessage<T extends { role: "user" | "ai" }>(
  messages: readonly T[],
): T | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") return messages[i];
  }
  return null;
}

const KIND_LIST = STATEMENT_KINDS.join(" | ");
const MASTERY_LIST = MASTERY_EVIDENCE_LEVELS.join(" | ");

// A profile holds for the reader whatever they are doing, so its receipt says
// so in those words (docs/info/88 记忆回写); so does a known, which is as much
// about them (docs/info/91 读者懂什么). A concern names itself.
function wroteLabel(kind: string, rewrote: boolean): string {
  if (kind === "profile" || kind === "known") return t(rewrote ? "chat.statements.rewroteAboutYou" : "chat.statements.wroteAboutYou");
  return t(rewrote ? "chat.statements.rewroteKind" : "chat.statements.wroteKind", { kind });
}

export function buildStatementTools(ctx: StatementToolContext): AgentTool[] {
  const message = ctx.message ?? null;
  if (!message || message.role !== "user") return [];
  const anchor = messageAnchor(message, ctx.threadId);
  // A statement is dated by its evidence and refuses to be dated by the clock
  // (store.ts), so an anchor that carries no timestamp would make every call to
  // this tool throw. Not mounting it is the honest form of that.
  if (!anchor || !anchorSpan(anchor)) return [];

  return [
    {
      name: "statement_write",
      label: () => t("chat.statements.writingSelf"),
      effect: "write",
      // Bookkeeping, not something the reader came here to read (docs/72): no
      // phase, no trace line, no receipt. It is still written to the thread
      // file with its receipt, and a call that fails still shows its red line.
      quiet: true,
      description:
        "Write down something the reader has just told you about themselves, in their own " +
        "words. Call it when they say how they want to be taught (\"stop drawing diagrams\", " +
        "\"give me an example first\"), what they have understood or are still stuck on, or " +
        "what they are keeping an eye on at the moment. A question asking what a term means " +
        "counts as them saying they do not know it: answer it, then write a known statement. " +
        "Only what they said: your own conclusions about this reader are observations and " +
        "go through observation_update, never through here. " +
        "Keep their wording — this is their claim about themselves, not your summary of it. " +
        "When what they now say overturns something already written down, pass that " +
        "statement's id as `supersedes`; the old one is kept, not deleted. " +
        "Mastery & semantic guardrails: never record a concept as mastered merely because " +
        'the reader said "懂了"/"got it" or parroted a formula form — distinguish ' +
        "explained-to-reader, reader-said-understood, reader-recalled-one-relation (record " +
        "`unverified`), and verified-transfer. Before persisting conceptual claims or analogies, " +
        "state explicit validity boundaries in `boundary` (e.g. A⁻¹TA = T iff AT = TA, never " +
        'over-broad "higher dimensions never cancel") and keep local/projected quantities distinct ' +
        "from global/total invariants (e.g. projected variance vs total variance). " +
        "The message they just sent is attached as the evidence automatically; there is no " +
        "parameter for it, and nothing else about them is recorded by this call.",
      parameters: Type.Object({
        kind: Type.String({
          description:
            `One of: ${KIND_LIST}. "profile" is how they read and how to teach them — the ` +
            `way they want things explained. "known" is one thing they understand or do not, ` +
            `one per statement ("Familiar with reinforcement learning", "Not familiar with ` +
            `symbolic regression"): write one when they ask what a term means (they do not ` +
            `know it) or say they already know it. "concern" is one thing they are watching ` +
            `at the moment; it is about now, not about who they are.`,
        }),
        text: Type.String({
          description:
            "The statement itself, one sentence, written as a claim about the reader " +
            "(\"Wants the derivation in full and no diagrams\"). Their wording wherever it " +
            "carries; do not generalise it into something they did not say.",
        }),
        supersedes: Type.Optional(
          Type.String({
            description:
              "The id (s-…) of the statement this one replaces, when the reader has just " +
              "overturned it. Leave it out for anything new.",
          }),
        ),
        expectedIntervalDays: Type.Optional(
          Type.Integer({
            minimum: 1,
            description:
              "concern only, and only when they said so: how often this is expected to come " +
              "up again, in days. Ignored on a profile statement.",
          }),
        ),
        mastery: Type.Optional(
          Type.String({
            description:
              `Optional mastery evidence level for "known" statements: ${MASTERY_LIST}. ` +
              'Do not pass "explained-to-reader" or "reader-said-understood" as settled mastery; ' +
              '"reader-recalled-one-relation" requires `unverified`.',
          }),
        ),
        unverified: Type.Optional(
          Type.String({
            description:
              "Optional one-line note of what remains unverified when recording provisional " +
              'understanding ("reader-recalled-one-relation").',
          }),
        ),
        boundary: Type.Optional(
          Type.String({
            description:
              "Optional explicit validity boundary for a conceptual or analogy statement " +
              "(e.g. when a low-dimensional intuition stops applying).",
          }),
        ),
      }),
      execute: async (args) => {
        const kind = String(args.kind ?? "").trim();
        if (!isStatementKind(kind)) throw new Error(`kind must be one of: ${KIND_LIST}`);
        const text = String(args.text ?? "").trim();
        if (!text) throw new Error("statement_write requires text: what the reader said about themselves");
        const rawMastery = args.mastery === undefined ? "" : String(args.mastery).trim();
        let mastery: MasteryEvidenceLevel | undefined;
        if (rawMastery) {
          if (!isMasteryEvidenceLevel(rawMastery)) {
            throw new Error(`mastery must be one of: ${MASTERY_LIST}`);
          }
          mastery = rawMastery;
        }
        const unverified = args.unverified === undefined ? undefined : String(args.unverified).trim();
        const boundary = args.boundary === undefined ? undefined : String(args.boundary).trim();
        const issues = validateStatementWrite({ kind, text, mastery, unverified, boundary });
        if (issues.length > 0) {
          throw new Error(issues.map((i) => i.message).join(" "));
        }
        const interval = args.expectedIntervalDays;
        const input: CreateStatementInput = {
          kind,
          text,
          author: "reader",
          evidence: [anchor],
          // Carried only where something reads it: a profile statement has no
          // expected interval, and storing one would be a field about recurrence
          // on a claim that does not recur (types.ts).
          ...(kind === "concern" && typeof interval === "number" ? { expectedIntervalDays: interval } : {}),
          ...(kind === "known" && mastery ? { mastery } : {}),
          ...(kind === "known" && unverified ? { unverified } : {}),
          ...(boundary ? { boundary } : {}),
        };

        const supersedes = args.supersedes === undefined ? "" : String(args.supersedes).trim();
        if (!supersedes) {
          const written = await ctx.store.createStatement(input);
          return {
            text: `Wrote ${written.id} (${written.kind}, in the reader's own words): ${written.text}`,
            receipt: { label: wroteLabel(written.kind, false), summary: written.text },
          };
        }

        // Checked before writing, and the reason handed back rather than
        // thrown away: a supersedes that names nothing would otherwise write a
        // second statement saying the same thing as the first, with nothing
        // linking the two.
        const old = await ctx.store.getStatement(supersedes);
        if (!old) {
          return {
            text: `No statement with id "${supersedes}", so nothing was written. Check the id, or leave supersedes out to write this as a new statement.`,
            receipt: null,
          };
        }
        if (old.supersededBy) {
          return {
            text: `${supersedes} was already superseded by ${old.supersededBy}, so nothing was written. Supersede ${old.supersededBy} instead if it is what the reader has now overturned.`,
            receipt: null,
          };
        }
        const written = await ctx.store.supersede(supersedes, input);
        if (!written) {
          return {
            text: `No statement with id "${supersedes}", so nothing was written.`,
            receipt: null,
          };
        }
        return {
          text: `Wrote ${written.id} (${written.kind}, in the reader's own words): ${written.text}\nIt supersedes ${supersedes}, which is kept.`,
          receipt: { label: wroteLabel(written.kind, true), summary: written.text },
        };
      },
    },
  ];
}
