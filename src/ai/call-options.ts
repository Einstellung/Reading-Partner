// The invoke contract a long AI call receives: an abort signal it must honor,
// and a progress callback fired with the cumulative received character count as
// deltas arrive.
//
// Declared here rather than beside the watchdog that supplies it
// (src/legion/durable/watchdog.ts). callModel takes these options and lives in
// src/ai, and src/ai may not import src/legion — legion runs agents on top of
// ai, never the other way round (tests/layering.test.ts). So the contract sits
// under both halves, and the watchdog re-exports it under the name every
// existing caller already imports.
export interface AiCallOptions {
  signal: AbortSignal;
  onProgress(chars: number): void;
  /** Called with each visible text delta as it streams (thinking deltas are excluded). */
  onDelta?(delta: string): void;
  /** A key the same across calls that resend one prompt, for providers that cache by key (call-setup.ts cacheKeySetup). */
  cacheKey?: string;
}
