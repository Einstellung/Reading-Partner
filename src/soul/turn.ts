// One assembly, for every turn the app takes (docs/61). What used to be a
// buildXTurn per domain — a reading turn, a retell turn, a coach turn, an info
// turn — each with its own copy of "gather the tools, compose the prompt, fit it
// to the window", is this: the desk says what is in front of the AI, the soul
// says what is known about the reader, and this puts the two together and prices
// the result.
//
// It knows about no domain. What a book contributes is written in src/reading;
// what the meals conversation contributes, in src/meals; this file only knows that
// items have tools, prompts, a history and a ladder.

import type { Api, Model } from "@earendil-works/pi-ai";
import { fitToBudget, type BudgetPurpose, type Rung } from "../budget";
import { listPlaces, type DeskItem, type DeskMemory, type DeskMessage, type OpenedDesk } from "../desk";
import { companionNameOf, type Settings } from "../platform/app/settings";
import type { ProviderId } from "../ai/auth/provider-ids";
import { providers, toPiMessages } from "../ai/providers";
import { modelIdFor, type ModelTier } from "../ai/model-tier";
import type { AgentTool } from "../legion/durable/contract";
import { withCodemode } from "../legion/codemode";
import { withEditData, type RaiseConfirmCard } from "../housekeeper/write";
import { soulMemorySection, soulShownIds, openSoul, type Soul } from "./self";
import { buildAboutAppTool, introBlock } from "./intro";
import type { BoxOrigin, BoxStore } from "../box";
import type { CatalogueIo } from "./catalogue";
import { logUsage, type TopicProposalSurface } from "../memory";

export interface AssembleInput {
  desk: OpenedDesk;
  // The conversation to replay when no item on the desk carries one.
  messages?: readonly DeskMessage[];
  // Which budget this call is spent out of (src/budget). Chat unless the caller
  // says otherwise, because a turn the reader is waiting for is the default.
  purpose?: BudgetPurpose;
  // The store the catalogue tools walk (catalogue.ts). Injected for the tests;
  // the one on disk otherwise. Nothing is walked while a turn is assembled — the
  // tools are built here and only read the store if the model calls one.
  catalogueIo?: CatalogueIo;
  // Where a topic proposal is drawn, for a conversation that has no topic yet
  // (memory/filing). A caller that passes nothing mounts no propose_topic and
  // carries no roster in its prompt: there would be no card to confirm.
  topic?: TopicProposalSurface;
  // What the soul is here to do on this surface (soul/roles.ts): "secretary" on
  // the info path, nothing at the door or on a legion errand. A name nothing
  // registered throws, the way an unregistered desk kind does.
  role?: string;
  // Where this turn is being held (docs/68). A desk whose material is a place
  // carries its own (DeskItem.origin) and the first such item wins; the door and
  // the briefing have no material and say so here. It fills the deliverTo of a
  // run delegated this turn, and nothing else reads it.
  origin?: BoxOrigin;
  // The Red Box the soul's covers are read from. The device's own unless a test
  // hands one in.
  box?: BoxStore;
  // Tools the surface mounts beside the soul's, for a desk that has nothing on
  // it to bring them: the door's own (soul/door.ts). Priced and checked for a
  // second owner with everything else.
  tools?: readonly AgentTool[];
  // What the surface tells the model beside its tools: the door's drafting
  // rules for a topic search (docs/info/88). Printed last.
  prompt?: string;
  // Where an edit_data change that waits for the reader puts its card
  // (docs/platform/687). A surface that passes nothing can show none, and such
  // a change is refused with nothing written.
  raiseConfirmCard?: RaiseConfirmCard;
}

export interface AssembledTurn {
  systemPrompt: string;
  tools: AgentTool[];
  messages: DeskMessage[];
  // A low-key line for the end of the reply, naming what this turn had to leave
  // out, or "" when nothing was dropped that the reader has a stake in.
  notice: string;
  // Set when the turn cannot be assembled small enough to leave the model room
  // to answer. Show this instead of sending; retrying changes nothing.
  refusal: string;
  // What the items handed back about themselves, merged in desk order.
  report: Record<string, unknown>;
  // Where this turn is being held, as the assembly resolved it: what the caller
  // said, or the first item on the desk that is a place. What fills the
  // deliverTo of a run delegated this turn (soul/delegate.ts).
  origin?: BoxOrigin;
}

/**
 * The configured model's metadata (its context window is all we want). A
 * synchronous catalog lookup — no credentials, no network. Null when settings
 * name a provider or model pi doesn't know, in which case the turn is assembled
 * without a budget rather than blocked on one.
 *
 * `tier` is which of the two models this turn will be sent to (ai/model-tier.ts).
 * It has to be the one that is really called: the window a turn is fitted to is
 * the window it is about to be sent into.
 */
export function configuredModel(s: Settings, tier: ModelTier = "talk"): Model<Api> | null {
  const provider = providers[s.defaultProviderId as ProviderId];
  if (!provider) return null;
  const modelId = modelIdFor(s, tier);
  return provider.getModels().find((m) => m.id === modelId) ?? null;
}

/**
 * Assemble one turn from a laid desk. Null when the signal aborted while the
 * soul was being read — the caller has already been superseded.
 */
export async function assembleTurn(input: AssembleInput): Promise<AssembledTurn | null> {
  const { desk, messages = [], purpose = "chat" } = input;
  const { items, env } = desk;
  const anchor = items.find((i) => i.memory !== undefined);
  const teller = items.find((i) => i.history !== undefined);
  // Where the reader is: what the caller said, or failing that the first item
  // on the desk that is a place at all.
  const origin = input.origin ?? items.find((i) => i.origin !== undefined)?.origin;
  const soul = await openSoul(env, anchor?.memory, input.topic, input.catalogueIo, input.role, {
    ...(origin === undefined ? {} : { origin }),
    ...(input.box === undefined ? {} : { box: input.box }),
  });
  if (env.signal?.aborted) return null;

  // The soul's tools first, then each item's in the order it lies on the desk.
  // Which order they go out in is nothing to the model — the prompt names them
  // from a table of its own (platform/app/context.ts) — but it is the order a
  // reader of this list would expect: what is always there, then what this desk
  // happens to hold.
  const surfaceTools = input.tools ?? [];
  // The short intro leads the prompt (docs/companion/90). about_app returns the
  // registered places and this turn's capabilities when the reader asks.
  // The roster includes role, soul and surface tools, followed by the mounted
  // abilities each desk item names. The items explain their other tools.
  // The intro's bytes depend on the name alone and about_app's description is
  // fixed, so the cache prefix holds whatever this turn's roster is.
  const name = companionNameOf(env.settings);
  const intro = introBlock(name);
  const abilities = items.flatMap((item) => {
    const named = new Set(item.abilities ?? []);
    return item.tools.filter((tool) => named.has(tool.name));
  });
  const aboutApp = buildAboutAppTool({
    name,
    places: listPlaces(),
    tools: [...soul.tools, ...surfaceTools, ...abilities],
  });
  // run_code last, built over the final list so a program can call every read
  // this desk holds, whoever brought it (docs/soul/686).
  // edit_data and undo_edit right after it, over the same reads, carrying who
  // asked and where a confirmation card goes (docs/platform/687).
  const tools = withEditData(
    withCodemode([...soul.tools, aboutApp, ...surfaceTools, ...items.flatMap((i) => i.tools)]),
    {
      initiator: { threadId: env.thread.id, ...(origin === undefined ? {} : { place: origin.place }) },
      ...(input.raiseConfirmCard ? { raiseCard: input.raiseConfirmCard } : {}),
    },
  );
  const toolNames = tools.map((t) => t.name);
  // Two tools answering to one name is the mistake openDesk refuses between two
  // items, and the assembly can make it in more ways than that: the soul's own
  // set rides every turn beside whatever the role put on and whatever the desk
  // holds. So the whole final list is walked once rather than the role against
  // the items — a name that means two things is one the model is handed twice,
  // and the harness that validates the list rejects it without being able to say
  // who the two owners were (docs/pitfall/324).
  const roleLabel = soul.role ? `the "${soul.role.id}" role` : "";
  const roleTools = new Set<AgentTool>(soul.role?.tools ?? []);
  const owned: { tool: AgentTool; by: string }[] = [
    ...soul.tools.map((tool) => ({
      tool,
      by: roleLabel !== "" && roleTools.has(tool) ? roleLabel : "the soul's own set",
    })),
    { tool: aboutApp, by: "the soul's own set" },
    ...surfaceTools.map((tool) => ({ tool, by: "the surface" })),
    ...items.flatMap((item) =>
      item.tools.map((tool) => ({ tool, by: `the "${item.kind}" desk item` })),
    ),
  ];
  const owner = new Map<string, string>();
  for (const { tool, by } of owned) {
    const held = owner.get(tool.name);
    if (held !== undefined) {
      throw new Error(`soul: ${held} and ${by} both offer the tool "${tool.name}"`);
    }
    owner.set(tool.name, by);
  }
  // What each item is told the rest of the desk brought. Its own paragraphs are
  // left out: it already has them and decides where they sit.
  const othersToolPrompts = new Map<DeskItem, readonly string[]>(
    items.map((item) => [item, items.filter((o) => o !== item).flatMap((o) => [...o.toolPrompts])]),
  );
  const report: Record<string, unknown> = {};
  for (const item of items) Object.assign(report, item.report ?? {});

  // The prompt as a function of what this pass gave up: the intro, then each
  // item's own text, in desk order, and the memory paragraph handed to the one
  // item that anchors it. A desk with one item on it produces the intro and
  // then that item's prompt byte for byte, which is what keeps the provider's
  // cache prefix where it was (docs/09).
  function composePrompt(dropped: ReadonlySet<string>): string {
    const memory = soulMemorySection(soul, anchor?.memory, dropped);
    // The duty of whoever is at the desk, ahead of what lies on it (docs/71):
    // who this is comes before what they are looking at. Nothing prints here on
    // a desk with no role loaded, which is every reading turn — the anchored
    // prompt stays byte for byte what it was (docs/09).
    const duty = soul.role?.duty ?? "";
    const blocks = items.map((item) =>
      item.prompt({
        dropped,
        memory: item === anchor ? memory : "",
        toolNames,
        toolPrompts: othersToolPrompts.get(item) ?? [],
      }),
    );
    // What no item speaks for. The memory paragraph goes to the item that
    // anchors the retrieval, and where no item does — an empty desk, a talk
    // being rehearsed — the soul prints it itself: what is known about the
    // reader is not about the material (docs/48). What the soul mounted
    // publishes goes last either way.
    if (!anchor) blocks.push(memory);
    blocks.push(soul.prompt);
    blocks.push(input.prompt ?? "");
    return [intro, duty, ...blocks].filter((p) => p !== "").join("\n\n");
  }

  // A turn replays only the conversation it is held in: the item carrying the
  // history composes it, trimmed by its own ladder, and with no such item the
  // caller's messages stand in. What was said over another desk reaches the
  // model through memory and retrieval, never as replayed messages.
  function composeMessages(dropped: ReadonlySet<string>): DeskMessage[] {
    return teller ? teller.history!.compose(dropped) : [...messages];
  }

  const rungs: readonly Rung<string>[] = teller?.rungs ?? [];
  const skip = new Set<string>();
  for (const item of items) for (const id of item.skip ?? []) skip.add(id);

  // Fit the call to the model's context window before it is sent. Left
  // unchecked, an over-full request comes back one token long with a normal
  // `done` and no error (docs/pitfall/65).
  const model = configuredModel(env.settings);
  if (!model) {
    afterFit(items, new Set());
    return {
      systemPrompt: composePrompt(new Set()),
      tools,
      messages: composeMessages(new Set()),
      notice: "",
      refusal: "",
      report,
      ...(origin === undefined ? {} : { origin }),
    };
  }
  const fitted = fitToBudget<string, DeskMessage>({
    model,
    tools,
    composePrompt,
    composeMessages,
    toPi: toPiMessages,
    rungs,
    purpose,
    skip,
  });
  // What this turn actually put in front of the reader (docs/48): one line per
  // id, once per turn, for the pass that is really sent — not once per pass the
  // ladder tried and threw away. A refused turn is sent to nobody and shows
  // nothing. Fire-and-forget: a log write that fails is a line lost, never a
  // turn lost.
  if (fitted.refusal === "") recordShown(soul, anchor?.memory, fitted.dropped);
  afterFit(items, fitted.dropped);
  return {
    systemPrompt: fitted.systemPrompt,
    tools,
    messages: fitted.messages,
    notice: fitted.notice,
    refusal: fitted.refusal,
    report,
    ...(origin === undefined ? {} : { origin }),
  };
}

function recordShown(
  soul: Soul,
  anchor: DeskMemory | undefined,
  dropped: ReadonlySet<string>,
): void {
  const shown = soulShownIds(soul, anchor, dropped);
  if (shown.length === 0) return;
  void logUsage(shown.map((id) => ({ kind: "shown" as const, id }))).catch(() => {});
}

function afterFit(items: readonly DeskItem[], dropped: ReadonlySet<string>): void {
  for (const item of items) item.afterFit?.(dropped);
}
