// A brief handoff from the audio correction to any mounted view of the row.
// The producer marks the pair immediately before publishing the text patch.
const LIFETIME_MS = 1_000;
const MAX_MARKS = 8;

interface Correction {
  before: string;
  after: string;
  expiresAt: number;
}

const corrections = new Map<number, Correction>();
let sequence = 0;

export function markVoiceCorrection(before: string, after: string): void {
  if (before === after) return;
  if (corrections.size >= MAX_MARKS) {
    const oldest = corrections.keys().next();
    if (!oldest.done) corrections.delete(oldest.value);
  }
  const id = ++sequence;
  corrections.set(id, { before, after, expiresAt: Date.now() + LIFETIME_MS });
  setTimeout(() => corrections.delete(id), LIFETIME_MS);
}

export function isVoiceCorrection(before: string, after: string): boolean {
  const now = Date.now();
  for (const mark of corrections.values()) {
    if (mark.expiresAt > now && mark.before === before && mark.after === after) return true;
  }
  return false;
}
