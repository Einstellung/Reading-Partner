// AgentTool to pi-durable tool registration (docs/soul/87, "工具的 replay").
// Registration is per process, one per name: the schema comes from a catalog
// known when the Harness opens, and each call resolves the conversation's desk
// (the tools today's build*Tools made for that book or place) through the
// resolver registered for its place, cached per conversation in memory.

import { awaitWithContext, type Context } from "@earendil-works/chord/context";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { ConversationId, JsonObject, ToolExecutionApi, ToolExecutionResult, ToolRegistration } from "@earendil-works/pi-durable";
import type { AgentTool, TurnToolCall } from "./contract";
import { normalizeToolResult } from "./tool-result";
import { DeskDoc, ThreadDoc, type ThreadOrigin } from "./extension";
import type { DurableRuntime } from "./harness";

/**
 * A tool whose call needs the Harness itself, such as one that runs a child
 * conversation (child.ts). `childTools` are the child's, installed when the
 * Harness opens so a replayed child finds them.
 */
export interface DurableTool extends AgentTool {
  runInDurable?(
    args: Record<string, unknown>,
    call: { api: ToolExecutionApi; runtime: DurableRuntime },
    context: Context,
  ): ReturnType<AgentTool["execute"]>;
  childTools?: readonly AgentTool[];
}

/** The tools of one desk: what today's opener and build*Tools give for this origin. */
export type DeskResolver = (origin: ThreadOrigin, context: Context) => Promise<readonly AgentTool[]>;

export class DeskCache {
  private readonly desks = new Map<ConversationId, Promise<readonly AgentTool[]>>();

  constructor(private readonly resolvers: Readonly<Record<string, DeskResolver>>) {}

  tools(conversationId: ConversationId, origin: ThreadOrigin, context: Context): Promise<readonly AgentTool[]> {
    const cached = this.desks.get(conversationId);
    if (cached) return cached;
    const resolver = this.resolvers[origin.place];
    if (!resolver) return Promise.reject(new Error(`no desk resolver for place "${origin.place}"`));
    const resolving = resolver(origin, context);
    this.desks.set(conversationId, resolving);
    resolving.catch(() => {
      if (this.desks.get(conversationId) === resolving) this.desks.delete(conversationId);
    });
    return resolving;
  }

  /** A new turn assembles a new desk. */
  forget(conversationId: ConversationId): void {
    this.desks.delete(conversationId);
  }

  clear(): void {
    this.desks.clear();
  }
}

/**
 * One registration for `spec`. Every wait in a call goes through the call's
 * context, so an abort, closing the app or a generation swap lets go of it at
 * once (docs/pitfall/508, 514); what the tool goes on to do is nobody's.
 */
export function toolRegistration(spec: AgentTool, desks: DeskCache, runtime: () => DurableRuntime): ToolRegistration {
  return {
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    ...(spec.replay === "safe" ? { replay: "safe" as const } : {}),
    async execute(args, api, context) {
      const origin = (await api.snapshot(ThreadDoc, api.conversationId, context))?.origin;
      if (!origin) throw new Error(`${spec.name}: this conversation has no thread`);
      const tools = await awaitWithContext(desks.tools(api.conversationId, origin, context), context);
      const tool: DurableTool | undefined = tools.find((t) => t.name === spec.name);
      if (!tool) throw new Error(`${spec.name} is not available here`);
      if (!tool.runInDurable) {
        const turn = tool.turnScoped ? (await api.snapshot(DeskDoc, api.conversationId, context))?.turn : undefined;
        return executeTool(tool, args, context, turn ? turnCall(api, turn, context) : undefined);
      }
      return toolContent(tool, await tool.runInDurable(args as Record<string, unknown>, { api, runtime: runtime() }, context));
    },
  };
}

/** Run one call of `tool`, letting go when `context` is cancelled, and shape its result for pi-durable. */
export async function executeTool(tool: AgentTool, args: unknown, context: Context, call?: TurnToolCall) {
  return toolContent(tool, await awaitWithContext(tool.execute(args as Record<string, unknown>, call), context));
}

function turnCall(api: ToolExecutionApi, turn: string, context: Context): TurnToolCall {
  return {
    id: `${api.taskId}:${api.callId}`,
    turn,
    signal: context.abortSignal,
    update: (key, change) => api.commit(async (tx) => {
      context.abortSignal?.throwIfAborted();
      const desk = await tx.doc(DeskDoc, api.conversationId);
      if (desk.turn !== turn) throw new Error("This tool call's turn has ended.");
      const before = desk.toolState?.[key];
      const { state, result } = change(before === undefined ? undefined : JSON.parse(before));
      desk.toolState = { ...desk.toolState, [key]: JSON.stringify(state) };
      return result;
    }, context),
  };
}

function toolContent(tool: AgentTool, raw: Awaited<ReturnType<AgentTool["execute"]>>): ToolExecutionResult {
  const { text, images, receipt } = normalizeToolResult(tool, raw);
  const output: (TextContent | ImageContent)[] = [{ type: "text", text }];
  for (const image of images) output.push({ type: "image", data: image.data, mimeType: image.mimeType });
  return receipt === undefined ? { output } : { output, details: receipt as unknown as JsonObject };
}
