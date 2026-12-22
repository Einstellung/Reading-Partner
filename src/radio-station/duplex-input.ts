import {
  nativeConversation,
  type ConversationEvent,
  type ConversationReason,
  type ConversationSource,
} from "../voice/conversation";

export interface DuplexInputOptions {
  conversation?: ConversationSource | null;
  locale?: string;
  contextualStrings?: string[];
  allowBackground?: boolean;
  onPartial?: (text: string) => void;
  onBargeIn?: () => void;
  onUtterance: (text: string) => void;
  onStateChange?: (running: boolean, reason?: ConversationReason) => void;
  onError?: (error: Error) => void;
}

export interface DuplexInputController {
  start(): Promise<boolean>;
  stop(): Promise<void>;
  isRunning(): boolean;
}

/**
 * Full-duplex hands-free voice listener for Radio Station programs. Runs under
 * `owner: "radio"` so an incoming phone call cleanly preempts radio listening.
 */
export function createDuplexInput(
  options: DuplexInputOptions,
): DuplexInputController {
  let activeSource: ConversationSource | null = null;
  let running = false;
  let starting = false;
  let opened = false;

  const handleEvent = (event: ConversationEvent) => {
    switch (event.kind) {
      case "speech-partial": {
        if (typeof event.text === "string") {
          options.onPartial?.(event.text);
        }
        return;
      }
      case "speech-stop": {
        options.onBargeIn?.();
        return;
      }
      case "speech-end": {
        options.onPartial?.("");
        if (typeof event.text === "string") {
          const trimmed = event.text.trim();
          if (trimmed) options.onUtterance(trimmed);
        }
        return;
      }
      case "state": {
        if (event.running === true) {
          opened = true;
          return;
        }
        if (event.running === false) {
          if (!opened && event.reason === "released") return;
          const source = activeSource;
          activeSource = null;
          running = false;
          opened = false;
          void source?.stop().catch(() => {});
          options.onPartial?.("");
          options.onStateChange?.(false, event.reason);
        }
        return;
      }
      default:
        return;
    }
  };

  async function start(): Promise<boolean> {
    if (running || starting) return true;
    const source =
      options.conversation !== undefined
        ? options.conversation
        : nativeConversation({
            locale: options.locale,
            contextualStrings: options.contextualStrings,
            ...(options.allowBackground ? { allowBackground: true } : {}),
            owner: "radio",
          });
    if (!source) return false;

    activeSource = source;
    running = true;
    starting = true;
    opened = false;
    try {
      await source.start(handleEvent);
      if (activeSource !== source) {
        await source.stop().catch(() => {});
        return false;
      }
      options.onStateChange?.(true, "opened");
      return true;
    } catch (error) {
      if (activeSource === source) {
        activeSource = null;
        running = false;
        opened = false;
      }
      options.onPartial?.("");
      options.onStateChange?.(false, "failed");
      options.onError?.(
        error instanceof Error ? error : new Error(String(error)),
      );
      return false;
    } finally {
      starting = false;
    }
  }

  async function stop(): Promise<void> {
    const source = activeSource;
    activeSource = null;
    const wasRunning = running;
    running = false;
    opened = false;
    options.onPartial?.("");
    if (source) {
      try {
        await source.stop();
      } catch {
        // Ignore teardown errors when stopping duplex listening.
      }
    }
    if (wasRunning) {
      options.onStateChange?.(false, "closed");
    }
  }

  return {
    start,
    stop,
    isRunning: () => running,
  };
}
