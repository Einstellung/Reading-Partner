import type { JsonValue } from "@earendil-works/chord/json";
import type { TurnToolCall } from "../legion/durable/contract";
import { contentHash } from "../platform/app/content-hash";
import type { VisualSource } from "./contract";
import { visualJson } from "./body";

export interface VisualData extends VisualSource {
  value: JsonValue;
}

interface VisualTurnState {
  sources: Record<string, VisualData>;
  attempts: string[];
  /** Precheck failures on the host's side that gave their attempt back. */
  hostFailures?: number;
  ready?: { callId: string; body: JsonValue };
}

export function updateVisualTurn<T>(call: TurnToolCall, change: (state: VisualTurnState) => T): Promise<T> {
  return call.update("visuals", (previous) => {
    const state = (previous as VisualTurnState | undefined) ?? { sources: {}, attempts: [] };
    const result = change(state);
    return { state: state as unknown as JsonValue, result };
  });
}

const TOO_LARGE = "\n\n[Visual source exceeds 16 KiB. Return a smaller JSON value with run_code.]";

/** Publish one host read or program result and give the model its opaque handle. */
export async function issueVisualSource(call: TurnToolCall, label: string, value: unknown): Promise<string> {
  const json = visualJson(value);
  if (json === null) return TOO_LARGE;
  const ref = `vs-${await contentHash(new TextEncoder().encode(JSON.stringify([call.turn, call.id, label, json])))}`;
  const source: VisualData = { ref, label, value: JSON.parse(json) as JsonValue };
  await updateVisualTurn(call, (state) => {
    state.sources[ref] = source;
  });
  return `\n\n[Visual source ${ref} · ${label}]`;
}

export function captureProgramResult(value: unknown, sources: readonly string[], call: TurnToolCall): Promise<string> {
  const from = sources.length === 0 ? "Example — program output" : `Computed from ${[...sources].sort().join("; ")}`;
  return issueVisualSource(call, from, value);
}
