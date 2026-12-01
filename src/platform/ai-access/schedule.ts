// When the AI switch is read (docs/platform/713, "AI 开关"): once on start, on
// coming back to the foreground when the last look is at least five minutes
// old, and whenever the Google sign-in flips. One look at a time; a trigger
// that lands while one is running waits for it instead of starting a second.

export const AI_ACCESS_FOREGROUND_GAP_MS = 5 * 60_000;

export interface AiAccessScheduleDeps {
  // One look: ask the server and record what it said. Never rejects.
  check: () => Promise<void>;
  now: () => number;
  observeForeground: (onForeground: () => void) => () => void;
  observeSignIn: (onChange: () => void) => () => void;
}

export interface AiAccessSchedule {
  start: () => () => void;
  // A look now, sharing one already running.
  check: () => Promise<void>;
}

export function createAiAccessSchedule(deps: AiAccessScheduleDeps): AiAccessSchedule {
  let running: Promise<void> | null = null;
  let lastStartedAt: number | null = null;
  // A sign-in flip while a look is running: that look may have used the old
  // account, so one more follows it.
  let again = false;

  function check(): Promise<void> {
    if (running) return running;
    lastStartedAt = deps.now();
    running = deps
      .check()
      .catch(() => {})
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          void check();
        }
      });
    return running;
  }

  function signInChanged(): void {
    if (running) again = true;
    else void check();
  }

  return {
    check,
    start: () => {
      void check();
      const offForeground = deps.observeForeground(() => {
        if (lastStartedAt === null || deps.now() - lastStartedAt >= AI_ACCESS_FOREGROUND_GAP_MS) void check();
      });
      const offSignIn = deps.observeSignIn(signInChanged);
      return () => {
        offForeground();
        offSignIn();
      };
    },
  };
}
