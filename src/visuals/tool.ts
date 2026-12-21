import type { JsonValue } from "@earendil-works/chord/json";
import { Type } from "typebox";
import type { AgentTool, ToolResult, TurnToolCall } from "../legion/durable/contract";
import { contentHash } from "../platform/app/content-hash";
import {
  parseVisualBody,
  visualJson,
  visualLibraries,
  visualSourceRefs,
  visualSteps,
  visualText,
  VISUAL_LIBRARY_VERSIONS,
} from "./body";
import {
  PRECHECK_BUDGET_MS,
  VISUAL_CODE_MAX_BYTES,
  VISUAL_MAX_REVISIONS,
  VISUAL_RUNTIME_VERSION,
  type Precheck,
  type PrecheckIssue,
  type PrecheckResult,
  type VisualBody,
  type VisualSpec,
} from "./contract";
import { reserveVisualPrecheck } from "./frame/budget";
import { livePrecheck } from "./precheck";
import { captureProgramResult, updateVisualTurn } from "./sources";
import { saveVisualSnapshot } from "./store";

export const RENDER_VISUAL_TOOL = "render_visual";

const MAX_DRAFTS = 1 + VISUAL_MAX_REVISIONS;
/** Host-side precheck failures per turn that do not spend a draft. */
const HOST_RETRIES = 2;
/** The tool's deadline is a safety net behind the precheck's own budget. */
const DEADLINE_MARGIN_MS = 1000;
const HOST_CODES: ReadonlySet<PrecheckIssue["code"]> = new Set(["timeout", "host-unavailable"]);
const NO_VISUAL = "Tell the reader the interactive graphic could not be shown, and keep the explanation in words.";
const RETRY = "The app could not finish the check, for example because it was in the background or busy. Call render_visual again with the same code.";
const queue = new Map<string, Promise<void>>();

export interface VisualToolDeps {
  threadId: string;
  precheck?: Precheck;
  saveSnapshot?: typeof saveVisualSnapshot;
  budgetMs?: number;
}

export function buildRenderVisualTool(deps: VisualToolDeps): AgentTool {
  return {
    name: RENDER_VISUAL_TOOL,
    label: () => "Checking an interactive graphic",
    effect: "write",
    replay: "safe",
    turnScoped: true,
    captureProgramResult,
    description:
      "Place one interactive explanation under this answer when coordinates, scales, or changing states matter. " +
      "Define mount({ root, data, libs, viewport, initialState, reportState }). Use sourceRefs issued by read_pages or run_code in this turn. " +
      "data has one { ref, label, value } entry per sourceRefs item, in the same order. Read data[index].value. " +
      "A page value contains documentId, revision, from, to and text. Use `return` in run_code to publish a JSON value. " +
      "Compute factual values from reads, or return worked-example parameters and label the example. " +
      "Keep numerical source values out of mount code. Optionally include structured steps for guided walkthrough playback. " +
      "Wait for ready or precheck feedback, then finish the explanation.",
    parameters: Type.Object({
      code: Type.String({ description: "JavaScript defining mount. Up to 32 KiB of UTF-8." }),
      libraries: Type.Array(Type.String({ description: "One of d3, three, katex." })),
      caption: Type.String({ description: "The title shown under the answer, in the reader's language." }),
      summary: Type.String({ description: "One or two sentences explaining what the graphic shows, in the reader's language." }),
      sourceRefs: Type.Array(Type.String({ description: "A host-issued visual source handle from this turn." })),
      steps: Type.Optional(Type.Array(Type.Object({
        id: Type.String({ description: "Unique identifier for this guided step." }),
        title: Type.Optional(Type.String({ description: "Short label for the step." })),
        narration: Type.String({ description: "Spoken or captioned explanation for this step." }),
        seek: Type.Optional(Type.Number({ description: "Normalized visual progress in 0..1." })),
        highlight: Type.Optional(Type.String({ description: "Object id or label highlighted in this step." })),
        takeaway: Type.String({ description: "One-sentence observation the reader should verify at this step." }),
        state: Type.Optional(Type.Object({
          stepId: Type.Optional(Type.String()),
          selectedObject: Type.Optional(Type.String()),
          observation: Type.Optional(Type.String()),
          progress: Type.Optional(Type.Number()),
          highlight: Type.Optional(Type.String()),
          params: Type.Optional(Type.Record(Type.String(), Type.Union([
            Type.String(),
            Type.Number(),
            Type.Boolean(),
            Type.Null(),
          ]))),
        }, { additionalProperties: false })),
      }, { additionalProperties: false }), { description: "Optional ordered walkthrough steps synchronized with the graphic." })),
    }, { additionalProperties: false }),
    async execute(args, call) {
      if (!call) return { text: `This turn has no visual context. ${NO_VISUAL}`, receipt: null };
      const running = (queue.get(call.turn) ?? Promise.resolve()).then(() => render(args, call, deps));
      const settled = running.then(() => {}, () => {});
      queue.set(call.turn, settled);
      try {
        return await running;
      } finally {
        if (queue.get(call.turn) === settled) queue.delete(call.turn);
      }
    },
  };
}

async function render(args: Record<string, unknown>, call: TurnToolCall, deps: VisualToolDeps): Promise<ToolResult> {
  call.signal?.throwIfAborted();
  const reservation = await updateVisualTurn(call, (state) => {
    if (state.ready) return { kind: "ready" as const, ready: state.ready };
    if (!state.attempts.includes(call.id)) {
      if (state.attempts.length >= MAX_DRAFTS) return { kind: "spent" as const };
      state.attempts.push(call.id);
    }
    const data = visualSourceRefs(args.sourceRefs) ? args.sourceRefs.map((ref) => state.sources[ref]) : [];
    return { kind: "draft" as const, data, left: MAX_DRAFTS - state.attempts.length };
  });
  if (reservation.kind === "ready") {
    const kept = reservation.ready.callId === call.id && parseVisualBody(reservation.ready.body);
    return kept ? ready(kept) : { text: "A graphic is already ready for this answer. Finish the explanation.", receipt: null };
  }
  if (reservation.kind === "spent") return { text: NO_VISUAL, receipt: null };

  const { left, data } = reservation;
  const revisions = `${left} revision${left === 1 ? "" : "s"} left.`;
  const reject = (detail: string): ToolResult => ({
    text: [detail, left ? `${revisions} Correct the draft and call render_visual again.` : NO_VISUAL].join("\n"),
    receipt: null,
  });
  // The draft was not at fault: give the attempt back, a bounded number of times per turn.
  const hostFailure = async (detail: string): Promise<ToolResult> => {
    const spared = await updateVisualTurn(call, (state) => {
      const used = state.hostFailures ?? 0;
      if (used >= HOST_RETRIES || !state.attempts.includes(call.id)) return false;
      state.hostFailures = used + 1;
      state.attempts = state.attempts.filter((id) => id !== call.id);
      return true;
    });
    const next = spared ? RETRY : left ? `${RETRY} ${revisions}` : NO_VISUAL;
    return { text: [detail, next].join("\n"), receipt: null };
  };
  if (Object.prototype.hasOwnProperty.call(args, "data")) return reject("Supply host-issued sourceRefs for data.");
  if (!visualText(args.code, VISUAL_CODE_MAX_BYTES)) return reject("code must be nonempty and at most 32 KiB in UTF-8.");
  if (!visualLibraries(args.libraries)) return reject("libraries must contain unique names drawn from d3, three, and katex.");
  if (typeof args.caption !== "string" || args.caption.trim() === "" || typeof args.summary !== "string" || args.summary.trim() === "") {
    return reject("Provide a caption and a summary.");
  }
  if (data.length === 0 || data.some((source) => source === undefined)) {
    return reject("Pass distinct host sourceRefs from this turn. Read the pages or return JSON with run_code first.");
  }
  if (args.steps !== undefined && !visualSteps(args.steps)) {
    return reject("steps must be a non-empty list of unique guided steps with id, narration, and takeaway.");
  }
  const json = visualJson(data);
  if (json === null) return reject("The resolved data exceeds 16 KiB in UTF-8. Use run_code to return a smaller value.");
  const spec: VisualSpec = {
    code: args.code,
    libraries: args.libraries,
    caption: args.caption,
    summary: args.summary,
    data: JSON.parse(json),
    ...(args.steps !== undefined ? { steps: JSON.parse(JSON.stringify(args.steps)) } : {}),
  };
  let check: PrecheckResult;
  try {
    const precheck = deps.precheck ?? livePrecheck({ acquireSlot: reserveVisualPrecheck });
    check = await checkDraft(spec, precheck, deps.budgetMs ?? PRECHECK_BUDGET_MS + DEADLINE_MARGIN_MS, call.signal);
  } catch (error) {
    call.signal?.throwIfAborted();
    return hostFailure(`Could not run the precheck: ${errorText(error)}`);
  }
  if (!check.ok) {
    const host = check.issues.length > 0 && check.issues.every((issue) => HOST_CODES.has(issue.code));
    return host ? hostFailure(formatIssues(check.issues, "Precheck did not finish.")) : reject(formatIssues(check.issues));
  }
  call.signal?.throwIfAborted();
  if (!check.snapshot) return reject("Precheck could not capture the first frame.");
  try {
    const snapshot = await (deps.saveSnapshot ?? saveVisualSnapshot)(check.snapshot);
    call.signal?.throwIfAborted();
    const id = `v-${await contentHash(new TextEncoder().encode(JSON.stringify([deps.threadId, call.turn, call.id])))}`;
    const body: VisualBody = {
      runtime: VISUAL_RUNTIME_VERSION,
      id,
      spec,
      sources: data.map(({ ref, label }) => ({ ref, label })),
      libVersions: Object.fromEntries(spec.libraries.map((name) => [name, VISUAL_LIBRARY_VERSIONS[name]])),
      snapshot,
    };
    await updateVisualTurn(call, (state) => {
      state.ready = { callId: call.id, body: body as unknown as JsonValue };
    });
    call.signal?.throwIfAborted();
    return ready(body);
  } catch (error) {
    call.signal?.throwIfAborted();
    return hostFailure(`Could not prepare the graphic: ${errorText(error)}`);
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 300) : "unknown error";
}

function ready(body: VisualBody): ToolResult {
  return {
    text: `ready ${body.id}`,
    receipt: { label: "Interactive graphic", summary: body.spec.summary, link: { kind: "visual", ...body } },
  };
}

async function checkDraft(spec: VisualSpec, precheck: Precheck, budget: number, signal?: AbortSignal): Promise<PrecheckResult> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const stop = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(`Precheck exceeded ${budget} ms.`)), budget);
  const interrupted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
  });
  try {
    return await Promise.race([interrupted, precheck(spec, { signal: controller.signal })]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

function formatIssues(issues: readonly PrecheckIssue[], heading = "Precheck failed."): string {
  const lines = issues.slice(0, 6).map((issue) => {
    const where = [
      `${issue.viewport.width}px ${issue.viewport.theme}`,
      issue.at?.slice(0, 100),
      issue.element?.slice(0, 100),
      issue.line === undefined ? undefined : `line ${issue.line}`,
      issue.rect && `box ${issue.rect.x},${issue.rect.y} ${issue.rect.width}×${issue.rect.height}`,
      issue.overflow === undefined ? undefined : `${issue.overflow}px overflow`,
    ].filter(Boolean).join(", ");
    return `- ${issue.code} (${where}): ${issue.message.slice(0, 300)}`;
  });
  return [heading, ...lines].join("\n");
}
