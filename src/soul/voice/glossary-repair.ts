import { speechUncertain, type ConversationEvent, type UncertainSpan } from "../../voice/conversation";

/** Confidence below which a recognizer span is treated as uncertain. */
export const LOW_CONFIDENCE_THRESHOLD = 0.5;

const MAX_CONTEXTUAL_STRINGS = 100;
const MAX_CONTEXTUAL_STRING_LEN = 100;

/** Merge, trim, dedupe, and cap contextual hot-word sources in priority order. */
export function mergeContextualStrings(...sources: readonly (readonly string[] | undefined)[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    for (const raw of source) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const clipped =
        trimmed.length > MAX_CONTEXTUAL_STRING_LEN ? trimmed.slice(0, MAX_CONTEXTUAL_STRING_LEN) : trimmed;
      if (seen.has(clipped)) continue;
      seen.add(clipped);
      merged.push(clipped);
      if (merged.length >= MAX_CONTEXTUAL_STRINGS) return merged;
    }
  }
  return merged;
}

function normalizeLatin(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

function maxEditDistance(normLength: number): number {
  if (normLength <= 4) return 1;
  if (normLength <= 8) return 2;
  return Math.floor(normLength * 0.3);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceSpanInText(text: string, spanText: string, replacement: string): string {
  const startsWord = /^[A-Za-z0-9]/.test(spanText);
  const endsWord = /[A-Za-z0-9]$/.test(spanText);
  const pattern = `${startsWord ? "(?<![A-Za-z0-9])" : ""}${escapeRegExp(spanText)}${endsWord ? "(?![A-Za-z0-9])" : ""}`;
  return text.replace(new RegExp(pattern), replacement);
}

interface Candidate {
  term: string;
  norm: string;
}

function findUniqueGlossaryMatch(spanText: string, candidates: readonly Candidate[]): string | null {
  if (!/[A-Za-z]/.test(spanText)) return null;
  const normSpan = normalizeLatin(spanText);
  if (normSpan.length < 3) return null;

  let bestDist = Infinity;
  let bestTerm: string | null = null;
  let tied = false;

  for (const candidate of candidates) {
    const budget = maxEditDistance(candidate.norm.length);
    if (Math.abs(candidate.norm.length - normSpan.length) > budget) continue;
    const dist = levenshtein(normSpan, candidate.norm);
    if (dist > budget) continue;
    if (dist < bestDist) {
      bestDist = dist;
      bestTerm = candidate.term;
      tied = false;
    } else if (dist === bestDist && candidate.term !== bestTerm) {
      tied = true;
    }
  }

  return bestTerm && !tied ? bestTerm : null;
}

/**
 * Repair low-confidence Latin proper nouns against the active glossary and return
 * the remaining unresolved spans so the front model can see them transiently.
 */
export function repairLowConfidenceText(
  text: string,
  uncertain: readonly UncertainSpan[] | undefined,
  glossary: readonly string[],
): { text: string; remainingUncertain: UncertainSpan[] } {
  const spans = uncertain ?? [];
  if (!text || spans.length === 0) {
    return { text, remainingUncertain: [...spans] };
  }

  const candidates: Candidate[] = [];
  for (const term of glossary) {
    const trimmed = term.trim();
    if (!trimmed || !/[A-Za-z]/.test(trimmed)) continue;
    const norm = normalizeLatin(trimmed);
    if (norm.length < 3) continue;
    candidates.push({ term: trimmed, norm });
  }

  let nextText = text;
  const remainingUncertain: UncertainSpan[] = [];
  for (const span of spans) {
    if (span.confidence >= LOW_CONFIDENCE_THRESHOLD) continue;
    const match = candidates.length > 0 ? findUniqueGlossaryMatch(span.text, candidates) : null;
    if (match) {
      if (span.text.trim() === match) continue;
      const replaced = replaceSpanInText(nextText, span.text, match);
      if (replaced !== nextText) {
        nextText = replaced;
        continue;
      }
    }
    remainingUncertain.push(span);
  }

  return { text: nextText, remainingUncertain };
}

/** Format unresolved low-confidence spans as an ephemeral front-model note. */
export function formatUncertainHint(spans: readonly UncertainSpan[]): string | null {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const span of spans) {
    if (span.confidence >= LOW_CONFIDENCE_THRESHOLD) continue;
    const trimmed = span.text.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    terms.push(trimmed);
  }
  if (terms.length === 0) return null;
  return `[ASR low-confidence: ${terms.join(", ")}]`;
}

/** Apply glossary-backed proper-noun repair to a conversation event if applicable. */
export function withLowConfidenceRepair(event: ConversationEvent, glossary: readonly string[]): ConversationEvent {
  if (event.kind !== "speech-end" && event.kind !== "final") return event;
  const spans = speechUncertain(event.uncertain);
  if (spans.length === 0) return event;
  const { text, remainingUncertain } = repairLowConfidenceText(event.text, spans, glossary);
  if (remainingUncertain.length === 0) {
    const { uncertain: _dropped, ...rest } = event;
    return { ...rest, text };
  }
  return { ...event, text, uncertain: remainingUncertain };
}
