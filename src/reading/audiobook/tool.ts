import { Type } from "typebox";
import type { AgentTool } from "../../legion/durable/contract";

export const START_AUDIOBOOK_TOOL = "start_book_lecture";

export const AUDIOBOOK_TOOL_PROMPT =
  `Call ${START_AUDIOBOOK_TOOL} when the reader asks to listen to a lecture on the current book, ` +
  'for example "给我讲讲这本书", "30分钟讲完这本书", or "start a book lecture". ' +
  "Pass a focus only if the reader asks the lecture to emphasize a specific topic.";

interface AudiobookToolOptions {
  enabled: boolean;
  isEpub: boolean;
  onStartLecture(focus?: string): unknown;
}

export function buildAudiobookTools(options: AudiobookToolOptions): AgentTool[] {
  if (!options.enabled || !options.isEpub) return [];
  return [
    {
      name: START_AUDIOBOOK_TOOL,
      label: () => "Starting book lecture",
      description: "Start a 30-minute spoken lecture on the EPUB book the reader has open.",
      effect: "write",
      parameters: Type.Object({
        focus: Type.Optional(Type.String({ description: "A topic the reader wants the lecture to emphasize." })),
      }),
      execute: async (args) => {
        const focus = typeof args?.focus === "string" ? args.focus : undefined;
        await options.onStartLecture(focus);
        return {
          text: "Started a 30-minute lecture on the current book.",
          receipt: {
            label: "Started book lecture",
            summary: focus || "30-minute lecture on the current book",
          },
        };
      },
    },
  ];
}
