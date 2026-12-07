// The chat cards a line whose experiment is off does not draw
// (platform/experiments). A card already in a conversation stays on disk and
// renders nothing until the switch is back on.

import type { CardKind, CardRegistry } from "./chat/chatParts";

export function hiddenCardKinds(): CardKind[] {
  return [];
}

const NoCard = () => null;

export function gatedRegistry(registry: CardRegistry, hidden: readonly CardKind[]): CardRegistry {
  if (hidden.length === 0) return registry;
  const out: Record<string, unknown> = { ...registry };
  for (const kind of hidden) out[kind] = NoCard;
  return out as CardRegistry;
}
