// One dream (docs/48, "dream"): read every observation nothing stands
// on yet, and write down what is generally true of this reader.
//
// The first version does this one thing. No retrieval, no concerns, no
// association, no forgetting marks — those are named in docs/48 and are not
// here.
//
// Pure but for the two things injected: the model call and the statement store.
// Everything that decides whether a model is called at all happens before it.

import { httpStatusFromMessage } from "../../ai/provider-failure";
import type { FailureReport } from "../../platform/account/failures";
import { errName } from "../../platform/std/errors";
import { classifyFailureText } from "../observations/distill";
import type { CreateStatementInput, Statement } from "../statements/types";
import { selectDreamCandidates, type DreamInput } from "./candidates";
import { materializeDream } from "./materialize";
import { parseProposals, validateProposals } from "./proposals";

// The part of the statement store a night touches. Deliberately narrow: dream
// appends and refreshes, and it deletes nothing (docs/48, "pass 只做追加和刷新").
export interface DreamStore {
  createStatement(input: CreateStatementInput): Promise<Statement>;
  addEvidence(id: string, evidence: readonly string[]): Promise<Statement | null>;
  supersede(oldId: string, input: CreateStatementInput): Promise<Statement | null>;
  // Points a statement at a replacement that already exists. One supersede
  // proposal may name several statements — the store holds the same conclusion
  // twice, once in each language — and supersede() mints the replacement for
  // the first of them; the rest are pointed at it with this.
  markSuperseded(id: string, byId: string): Promise<Statement | null>;
}

export interface DreamModelRequest {
  systemPrompt: string;
  task: string;
}

// Returns the reply text. A failure throws, and comes back as the "failed"
// outcome.
export type DreamCallModel = (request: DreamModelRequest) => Promise<string>;

export interface DreamRunInput extends DreamInput {
  // The hash the last run finished on, or null when there has not been one.
  lastInputHash?: string | null;
}

// Which of the three the run ended in. The enum is the waterline rule
// (docs/research/dream调研.md, "结局枚举决定水位线"): "merged" and "no-change" advance
// lastInputHash, "failed" leaves it where it was so the same input is
// reconsidered rather than written off.
export type DreamOutcome = "no-change" | "merged" | "failed";

// Why a run ended "failed": the error's own name and message, or for a reply that
// could not be used, which step it broke at. Never the model's own words.
export interface DreamFailure {
  name: string;
  message: string;
}

// The longest message kept, in the event line and in dream-state.json.
export const DREAM_FAILURE_MESSAGE_CAP = 500;

// Where a failed run stopped: the model call threw ("request", which covers
// resolving the provider and the context gate as well as the HTTP call), or it
// answered with something that is not a JSON array ("parse"). Nothing after
// that fails a run: a proposal the rules or the store refuse is one proposal
// dropped.
export type DreamFailureStage = "request" | "parse";

export interface DreamResult {
  outcome: DreamOutcome;
  // Observations offered to the model this run.
  candidates: number;
  // Statements created, supported or superseded.
  written: number;
  // Proposals the rules threw away, plus any the store refused.
  dropped: number;
  // The hash to record, and null on any outcome that must not advance it. The
  // caller stores what it is given rather than deciding, so the rule above lives
  // in one place.
  inputHash: string | null;
  // The length of the material the model is or would be sent, in characters.
  inputChars: number;
  // Present on "failed" only.
  failure?: DreamFailure;
  failureStage?: DreamFailureStage;
}

// What a thrown value says about itself: its name and its message, the same
// pair a distill failure line carries.
export function describeThrown(e: unknown): DreamFailure {
  const message = e instanceof Error ? e.message : String(e);
  return { name: errName(e), message: message.slice(0, DREAM_FAILURE_MESSAGE_CAP) };
}

// A failed run as a row for the backend (docs/platform/723): the stage, the
// category the failure's own text falls in, its name, the status the text
// states, the model it was for and the size of the material. The message stays
// on the device.
export function dreamFailureReport(
  result: DreamResult,
  model: { providerId: string; modelId: string } | null,
  occurredAt: number,
): FailureReport | null {
  if (result.outcome !== "failed" || !result.failure) return null;
  const stage = result.failureStage ?? "request";
  const { name, message } = result.failure;
  return {
    job: "dream",
    stage,
    code: stage === "parse" ? "parse" : classifyFailureText(`${name}: ${message}`),
    errorName: name,
    httpStatus: stage === "parse" ? null : httpStatusFromMessage(message),
    provider: model?.providerId ?? null,
    model: model?.modelId ?? null,
    inputChars: result.inputChars,
    occurredAt,
  };
}

export const DREAM_SYSTEM_PROMPT = [
  "You are going over one reader's observations at the end of the day and writing down",
  "what is generally true of them.",
  "",
  "An observation is something that happened on a day. A statement is what you conclude",
  "from several of them. A statement carries no date and no hedging — it is a claim, and",
  "the observations behind it are what it rests on. Two kinds:",
  "- profile: how this reader reads and wants to be taught (\"Wants the full derivation, no",
  "  diagrams\").",
  "- known: one thing they understand or do not, one per statement (\"Familiar with",
  "  reinforcement learning\", \"Not familiar with symbolic regression\"). It rests only on",
  "  understood-concept and stuck-point observations.",
  "",
  "Rules:",
  "- A statement needs at least two observations from two different days behind it.",
  "  Something that happened once is not something that is true of a person.",
  "- Write only what the observations support. Do not reach past them.",
  "- Respect mastery evidence levels: never promote `explained-to-reader` or",
  "  `reader-said-understood` into a settled mastery statement; keep provisional",
  "  progress and unverified gaps accurate.",
  "- Semantic check: never persist over-broad generalizations without their validity",
  "  boundary (e.g. A⁻¹TA = T iff AT = TA, never \"higher dimensions never cancel\"),",
  "  and keep local/projected quantities distinct from global/total invariants.",
  "- When an observation is already covered by a statement that stands, support that",
  "  statement with it rather than writing the claim a second time.",
  "- Supersede a statement only when the evidence has turned against it, or when its",
  "  wording is plainly wrong now. A statement written by the reader is never superseded;",
  "  support it instead. What the reader said about themselves beats what you conclude:",
  "  when your reading of the observations disagrees with a statement by the reader,",
  "  leave it standing and write nothing against it.",
  "- A profile statement of yours that says what they understand or are stuck on belongs",
  "  in known: supersede it with a known statement (give \"kind\":\"known\").",
  "- When two standing statements say the same thing, supersede both with one statement",
  "  that carries the union of their evidence.",
  "- Write the statement in the language the observations are written in.",
  "- Write the claim itself. Never put an observation id in the text: the evidence list",
  "  carries them.",
  "",
  "Answer with one JSON array and nothing else. Each element is one of:",
  '  {"action":"state","kind":"profile","text":"...","evidence":[1,4]}',
  '  {"action":"state","kind":"known","text":"...","evidence":[2,5]}',
  '  {"action":"support","statement":2,"evidence":[7]}',
  '  {"action":"supersede","statement":2,"text":"...","evidence":[3,9]}',
  '  {"action":"supersede","statement":[2,11],"text":"...","evidence":[3,9]}',
  '  {"action":"supersede","statement":5,"kind":"known","text":"...","evidence":[6,8]}',
  "",
  "`evidence` holds numbers from the observation list; `statement` is a number from the",
  "statement list, or a list of them when one statement replaces several. An empty array",
  "is a good answer when nothing has come together yet.",
].join("\n");

const TASK_TAIL = "\nSend the JSON array now.";

export async function runDream(
  input: DreamRunInput,
  callModel: DreamCallModel,
  store: DreamStore,
): Promise<DreamResult> {
  const candidates = selectDreamCandidates(input);
  const material = materializeDream(candidates);
  const idle: DreamResult = {
    outcome: "no-change",
    candidates: candidates.observations.length,
    written: 0,
    dropped: 0,
    inputHash: material.hash,
    inputChars: material.text.length,
  };
  // Nothing to read, or the same bytes as last night. Either way there is
  // nothing a model could say that it did not already say, so it is not called.
  // The hash still advances on the empty case: it is what the next night
  // compares against, and an empty input is a real state of the store.
  if (candidates.observations.length === 0) return idle;
  if (input.lastInputHash === material.hash) return idle;

  let reply: string;
  try {
    reply = await callModel({
      systemPrompt: DREAM_SYSTEM_PROMPT,
      task: material.text + TASK_TAIL,
    });
  } catch (e) {
    return {
      ...idle,
      outcome: "failed",
      inputHash: null,
      failure: describeThrown(e),
      failureStage: "request",
    };
  }

  const raw = parseProposals(reply);
  // An answer that is not an array is a failed night rather than an empty one:
  // the model was asked and its answer was lost, which is not the same as it
  // having nothing to say.
  if (raw === null) {
    return {
      ...idle,
      outcome: "failed",
      inputHash: null,
      failure: {
        name: "ReplyParseError",
        message: `parse: no JSON array in the reply (${reply.length} chars)`,
      },
      failureStage: "parse",
    };
  }

  const { accepted, dropped } = validateProposals(raw, candidates);
  let written = 0;
  let refused = 0;
  for (const proposal of accepted) {
    const evidence = proposal.evidence.map((i) => candidates.observations[i - 1].id);
    try {
      if (proposal.action === "state") {
        await store.createStatement({
          kind: proposal.kind,
          text: proposal.text,
          author: "dream",
          evidence,
        });
        written += 1;
        continue;
      }
      if (proposal.action === "support") {
        const target = candidates.statements[proposal.statement - 1];
        if (await store.addEvidence(target.id, evidence)) written += 1;
        else refused += 1;
        continue;
      }
      const targets = proposal.statements.map((i) => candidates.statements[i - 1]);
      // The first target mints the replacement; the rest are pointed at it. The
      // replacement keeps the first target's kind unless the model named one —
      // every target passed the author rule, so they are all statements a night
      // wrote, and a night writes profile and known.
      const replacement = await store.supersede(targets[0].id, {
        kind: proposal.kind ?? targets[0].kind,
        text: proposal.text,
        author: "dream",
        evidence,
      });
      if (!replacement) {
        // Nothing was created, so there is nothing for the other targets to
        // point at and none of them is touched.
        refused += 1;
        continue;
      }
      written += 1;
      for (const target of targets.slice(1)) {
        // Counted one at a time: a target that went away, or that something
        // else already replaced, costs that target and not the replacement
        // which is on disk either way.
        if (await store.markSuperseded(target.id, replacement.id)) written += 1;
        else refused += 1;
      }
    } catch {
      // One write refused — evidence the store could not date, a statement that
      // went away between the read and the write — is one proposal lost, not a
      // failed night. The proposals are independent of each other, and the ones
      // already written are on disk: reporting failure here would hold the
      // waterline back and offer the same batch again tomorrow, on top of what
      // it already wrote.
      refused += 1;
    }
  }

  return {
    outcome: "merged",
    candidates: candidates.observations.length,
    written,
    dropped: dropped + refused,
    inputHash: material.hash,
    inputChars: material.text.length,
  };
}
