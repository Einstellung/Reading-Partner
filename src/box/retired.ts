// What Intel left in the box (removed 2026-11, docs/companion/68).
//
// Intel's cables, the briefing's own items and the runs its rounds delegated
// still sit in synced boxes, and a build older than the removal can still write
// one. The store reads past them (store.ts) and the box-intel marker takes them
// off every device that runs this build (intel-marker.ts). Both ask this one
// matcher, which reads a parsed file rather than a BoxItem: a cable no longer
// parses as one.

/** The run kinds only Intel's rounds delegated. */
const INTEL_RUN_KINDS = new Set([
  "brief-issue",
  "collect",
  "topic-search",
  "topic-search-halt",
  "topic-search-failed",
  "meals-photos",
]);

/**
 * Whether a parsed box file is from a retired line (Intel, removed 2026-11, or
 * meals, extracted 2026-12): a cable, anything delivered to a briefing or meals,
 * or a run of a kind only those lines delegated.
 */
export function isIntelLeftover(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (item.source === "cable") return true;
  const origin = item.origin as Record<string, unknown> | null | undefined;
  if (
    origin !== null &&
    typeof origin === "object" &&
    (origin.place === "briefing" || origin.place === "meals")
  ) {
    return true;
  }
  return item.source === "run" && typeof item.kind === "string" && INTEL_RUN_KINDS.has(item.kind);
}
