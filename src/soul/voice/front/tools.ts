// The front's four tools (docs/companion/136 "前台接口"、"delegate"、"落盒"). The
// only side effects are handing work off and calling it back, both of which can
// be undone, and stopping a read-out. What a call answers is never fed back to the model: the front's turn
// ends with its sentence (136 "级联前台的一次回复"), so the answer is for the log.

import { Type } from "typebox";
import type { AgentTool } from "../../../legion/durable/contract";

export const FRONT_TOOL_NAMES = ["delegate", "cancel", "read_out", "stop_reading"] as const;

/** What the tools do, by list number. The cascade front implements it. */
export interface FrontActions {
  /** `said` is the reader's words that dropped it, kept for the trace. */
  cancel(number: number, said: string): Promise<string>;
  readOut(number: number): Promise<string>;
  /** Null: every result being read or waiting to be read. */
  stopReading(number: number | null): Promise<string>;
}

const numberParam = (what: string) => Type.Number({ description: `The number in the list of the ${what}.` });

function num(v: unknown, tool: string): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${tool} needs a number from the list.`);
  return n;
}

/** `delegate` is the back half's (soul/think's buildCallDelegateTool), passed in. */
export function buildFrontTools(delegate: AgentTool, actions: FrontActions): AgentTool[] {
  return [
    delegate,
    {
      name: "cancel",
      label: () => "Calling it back",
      effect: "write",
      gate: "instruction",
      description:
        "Only when the reader says they no longer want that one request (\"forget the weather\"): call it back. " +
        "It is dropped without landing anywhere. Thanks, goodbye, \"that's all\" or hanging up drops nothing: " +
        "what is out still lands in the box. A changed request is delegate with replaces, not cancel.",
      parameters: Type.Object({
        number: numberParam("run to call back"),
        said: Type.String({ description: "The reader's words that drop this request, as they said them." }),
      }),
      execute: async (args) => actions.cancel(num(args.number, "cancel"), String(args.said ?? "")),
    },
    {
      name: "read_out",
      label: () => "Reading it out",
      effect: "read",
      description:
        "Read a result out to the reader word for word, when they ask to hear it again or to go on with one that was cut off. " +
        "You do not say the text yourself.",
      parameters: Type.Object({ number: numberParam("result to read out") }),
      execute: async (args) => actions.readOut(num(args.number, "read_out")),
    },
    {
      name: "stop_reading",
      label: () => "Stopping the reading",
      effect: "read",
      description:
        "When the reader says they will read it themselves or do not need it read, in any words: stop reading results out. " +
        "They stay on the screen and are not read again unless the reader asks.",
      parameters: Type.Object({
        number: Type.Optional(
          Type.Number({ description: "Only when the reader means one result: its number in the list. Leave out to stop all reading." }),
        ),
      }),
      execute: async (args) =>
        actions.stopReading(args.number === undefined || args.number === null ? null : num(args.number, "stop_reading")),
    },
  ];
}
